// Ansoff (formerly Foresight Scanner) desktop app: runs the scanning console locally with each person's own API keys.
const { app, BrowserWindow, ipcMain, safeStorage, dialog, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const engines = require("./lib/engines");
const llm = require("./lib/llm");
const openrouterAuth = require("./lib/openrouter-auth");
const pkg = require("./package.json");

let autoUpdater = null;
try { autoUpdater = require("electron-updater").autoUpdater; } catch { /* updater not installed in dev */ }
// Unsigned Mac apps can't replace themselves, so on a Mac the app only tells people a new version is out.
if (autoUpdater && process.platform === "darwin") autoUpdater.autoDownload = false;

// The app was called "Foresight Scanner" before 1.1.0. Keep that data folder so nobody loses their scans or keys.
// Test runs use a throwaway folder instead.
app.setPath("userData", process.env.FSD_SMOKE_DIR || path.join(app.getPath("appData"), "Foresight Scanner"));
const DATA = app.getPath("userData");
const FILES = { store: path.join(DATA, "store.json"), settings: path.join(DATA, "settings.json"), page: path.join(DATA, "console") };
const KEY_NAMES = ["OPENROUTER_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY", "COMPAT_API_KEY", "BRAVE_API_KEY", "OPENALEX_API_KEY", "GITHUB_TOKEN"];
const DEFAULTS = { provider: "openrouter", models: {}, baseUrl: "", repo: pkg.consoleRepo || "", pageUpdates: true, appUpdates: true, keys: {} };
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

let mainWin = null, settingsWin = null;

/* ---------- files ---------- */
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } }
function writeJson(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(value)); fs.renameSync(tmp, file); }

/* ---------- settings and encrypted keys ---------- */
let settings = Object.assign({}, DEFAULTS, readJson(FILES.settings, {}));
if (settings.repo === "Lesterhau/foresight-scanner") settings.repo = pkg.consoleRepo; // the repository was renamed with the app
const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
function getKey(name) {
  const k = settings.keys[name]; if (!k) return "";
  try { return k.enc ? safeStorage.decryptString(Buffer.from(k.v, "base64")) : Buffer.from(k.v, "base64").toString("utf8"); } catch { return ""; }
}
function setKey(name, value) {
  if (!KEY_NAMES.includes(name)) return;
  value = String(value || "").trim();
  if (!value) { delete settings.keys[name]; return; }
  settings.keys[name] = canEncrypt() ? { enc: true, v: safeStorage.encryptString(value).toString("base64") } : { enc: false, v: Buffer.from(value, "utf8").toString("base64") };
}
engines.setKeySource(getKey);
const llmReady = () => { const p = llm.PROVIDERS[settings.provider]; return !!p && (p.keyOptional ? (settings.provider !== "compat" || !!settings.baseUrl) : !!getKey(p.key)); };
const aiName = () => (llmReady() ? llm.PROVIDERS[settings.provider].label : "");
function publicSettings() {
  return {
    provider: settings.provider, models: settings.models, baseUrl: settings.baseUrl, repo: settings.repo, pageUpdates: settings.pageUpdates, appUpdates: settings.appUpdates,
    keys: Object.fromEntries(KEY_NAMES.map((n) => [n, !!settings.keys[n]])), encrypted: canEncrypt(), providers: Object.fromEntries(Object.entries(llm.PROVIDERS).map(([id, p]) => [id, { label: p.label, key: p.key, presets: llm.presets()[id] || {} }])),
    version: app.getVersion(), pageVersion: currentPage().version, dataDir: DATA,
  };
}

/* ---------- the console page: bundled copy, or a newer copy pulled from GitHub ---------- */
const BUNDLED = { dir: path.join(__dirname, "app"), version: readJson(path.join(__dirname, "app", "page-version.json"), { version: 0 }).version };
function currentPage() {
  const cached = readJson(path.join(FILES.page, "page-version.json"), null);
  if (settings.pageUpdates && cached && cached.version > BUNDLED.version && fs.existsSync(path.join(FILES.page, "console.html"))) return { dir: FILES.page, version: cached.version };
  return BUNDLED;
}
// Model presets that arrive with console updates replace retired models without a new app version.
const MODELS_FILE = path.join(FILES.page, "models.json");
llm.setPresets(readJson(path.join(__dirname, "app", "models.json"), null));
if (settings.pageUpdates) llm.setPresets(readJson(MODELS_FILE, null));
async function checkModels(raw) {
  try {
    const obj = JSON.parse(await fetchText(raw + "models.json"));
    if (llm.setPresets(obj)) { fs.mkdirSync(FILES.page, { recursive: true }); writeJson(MODELS_FILE, obj); }
  } catch { /* keep the presets we have */ }
}
async function fetchText(url) { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); }
// Downloads console.html from the configured repo when its page-version.json is newer. Returns a short status line.
async function checkPageUpdate() {
  if (!settings.pageUpdates) return "Automatic fixes are turned off.";
  if (!REPO_RE.test(settings.repo || "")) return "No GitHub project is set for updates (Settings, Updates, Advanced).";
  const raw = `https://raw.githubusercontent.com/${settings.repo}/main/app/`;
  await checkModels(raw);
  const remote = JSON.parse(await fetchText(raw + "page-version.json"));
  if (!(remote.version > currentPage().version)) return `The scanning page is up to date (version ${currentPage().version}).`;
  const html = await fetchText(raw + "console.html");
  if (!/Foresight Scanning Console/.test(html) || !html.includes('src="shim.js"')) throw new Error("The downloaded update didn't look right, so it was not used.");
  fs.mkdirSync(FILES.page, { recursive: true });
  fs.writeFileSync(path.join(FILES.page, "console.html"), html);
  fs.copyFileSync(path.join(BUNDLED.dir, "shim.js"), path.join(FILES.page, "shim.js"));
  writeJson(path.join(FILES.page, "page-version.json"), { version: remote.version });
  return `The scanning page was updated to version ${remote.version}.`;
}

/* ---------- windows ---------- */
const webPreferences = { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true };
function guardLinks(win) {
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); } });
}
function createMain() {
  mainWin = new BrowserWindow({ width: 1320, height: 900, minWidth: 760, minHeight: 560, title: "Ansoff", backgroundColor: "#f6f4ef", webPreferences });
  guardLinks(mainWin);
  mainWin.loadFile(path.join(currentPage().dir, "console.html"));
  mainWin.on("closed", () => { mainWin = null; });
}
function openSettings() {
  if (settingsWin) { settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({ width: 720, height: 820, parent: mainWin || undefined, title: "Settings", backgroundColor: "#f6f4ef", webPreferences });
  guardLinks(settingsWin);
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, "app", "settings.html"));
  settingsWin.on("closed", () => { settingsWin = null; });
}
function buildMenu() {
  const isMac = process.platform === "darwin";
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [{ label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings }, { label: "Get latest fixes", click: () => getLatestFixes(null) }, { type: "separator" }, { label: "Open data folder", click: () => shell.openPath(DATA) }, { type: "separator" }, isMac ? { role: "close" } : { role: "quit" }] },
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { label: "Help", submenu: [
      { label: "Get latest fixes", click: () => getLatestFixes(null) },
      ...(REPO_RE.test(settings.repo || "") ? [{ label: "Project page", click: () => shell.openExternal(`https://github.com/${settings.repo}`) }] : []),
      { label: `About (version ${app.getVersion()})`, enabled: false },
    ] },
    // A one-click item in the menu bar (Windows): the thing to tell people when a fix is out.
    ...(isMac ? [] : [{ label: "Get latest fixes", click: () => getLatestFixes(null) }]),
  ]));
}
const newer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
// "Get latest fixes": pulls the newest console (applied right away) and, on Windows, downloads and installs the newest app
// version, then offers to restart. Used from the menu (dialogs) and from Settings (returns the lines to show).
let fixing = null;
function getLatestFixes(fromSettings) {
  if (!fixing) fixing = runFixes(fromSettings).finally(() => { fixing = null; });
  return fixing;
}
async function runFixes(fromSettings) {
  const lines = [];
  if (!settings.pageUpdates) { settings.pageUpdates = true; writeJson(FILES.settings, settings); lines.push("Automatic fixes were turned off; they are on again."); }
  try {
    const msg = await checkPageUpdate();
    lines.push(msg);
    if (/updated/.test(msg) && mainWin) mainWin.loadFile(path.join(currentPage().dir, "console.html"));
  } catch (e) { lines.push(`Couldn't download fixes: ${e.message}`); }
  let restart = null;
  if (process.windowsStore) lines.push("The Microsoft Store installs new app versions for you.");
  else if (!autoUpdater || !app.isPackaged) lines.push("New app versions install in the installed app only.");
  else {
    try {
      const r = await autoUpdater.checkForUpdates();
      const v = r && r.updateInfo && r.updateInfo.version;
      if (v && newer(v, app.getVersion())) {
        if (process.platform === "win32") {
          await (r.downloadPromise || autoUpdater.downloadUpdate());
          restart = v;
          lines.push(`App version ${v} is downloaded and ready.`);
        } else {
          lines.push(`App version ${v} is out. On a Mac, download it from the project page (it opens now) and drag it into Applications again. Your scans and settings are kept.`);
          if (REPO_RE.test(settings.repo || "")) shell.openExternal(`https://github.com/${settings.repo}#download`);
        }
      } else lines.push(`The app is up to date (version ${app.getVersion()}).`);
    } catch (e) { lines.push(`Couldn't check for a new app version: ${e.message}`); }
  }
  const parent = (fromSettings && settingsWin) || mainWin || undefined;
  if (restart) {
    const { response } = await dialog.showMessageBox(parent, { type: "info", buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1, message: `Ansoff ${restart} is ready`, detail: "Restart to finish installing it. It takes a few seconds, and your scans and settings are kept. If you choose Later, it installs the next time you close the app." });
    if (response === 0) { setImmediate(() => autoUpdater.quitAndInstall(true, true)); }
  } else if (!fromSettings) dialog.showMessageBox(parent, { message: "Get latest fixes", detail: lines.join("\n") });
  return lines.join("\n");
}
function checkAppUpdate(manual) {
  if (process.windowsStore) return; // the Store updates Store installs
  if (!autoUpdater || !app.isPackaged) { if (manual) dialog.showMessageBox({ message: "App updates work in the installed app only." }); return; }
  if (!settings.appUpdates && !manual) return;
  autoUpdater.checkForUpdatesAndNotify().then((r) => { if (manual && (!r || !r.updateInfo || r.updateInfo.version === app.getVersion())) dialog.showMessageBox({ message: "You have the latest version." }); })
    .catch((e) => { if (manual) dialog.showMessageBox({ message: `Couldn't check for updates: ${e.message}` }); });
}

/* ---------- bridge for the page (see preload.js and app/shim.js) ---------- */
const errMsg = (e) => (e && e.message) || String(e);
// Only the app's own local pages may use the bridge.
const fromApp = (e) => { try { return String(e.senderFrame && e.senderFrame.url).startsWith("file:"); } catch { return false; } };
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!fromApp(e)) throw new Error("[not_granted] Not allowed."); return fn(e, ...a); });
ipcMain.on("app:ai-name", (e) => { e.returnValue = fromApp(e) ? aiName() : ""; });
handle("store:load", () => readJson(FILES.store, {}));
handle("store:save", (e, data) => { if (data && typeof data === "object") writeJson(FILES.store, data); return true; });
handle("search:status", () => engines.status());
handle("search:run", async (e, args) => { try { return await engines.runSearch(args || {}); } catch (err) { throw new Error(`[tool_error] ${errMsg(err)}`); } });
handle("llm:complete", (e, req) => llm.complete(settings, getKey, req || {}));
handle("downloads:save", async (e, { filename, data } = {}) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.basename(String(filename || "export.csv")) });
  if (r.canceled || !r.filePath) throw new Error("[cancelled] Save cancelled.");
  fs.writeFileSync(r.filePath, typeof data === "string" ? data : Buffer.from(data || ""));
  return { saved: true };
});
handle("settings:get", () => publicSettings());
handle("settings:set", (e, { patch = {}, keys = {} } = {}) => {
  if (patch.provider && llm.PROVIDERS[patch.provider]) settings.provider = patch.provider;
  if (patch.models && typeof patch.models === "object") settings.models = Object.fromEntries(Object.entries(patch.models).filter(([p]) => llm.PROVIDERS[p]).map(([p, m]) => [p, ["recommended", "budget", "best"].includes(m && m.preset) ? { preset: m.preset } : { quick: String((m && m.quick) || "").trim().slice(0, 100), default: String((m && m.default) || "").trim().slice(0, 100) }]));
  if (typeof patch.baseUrl === "string") settings.baseUrl = patch.baseUrl.trim().slice(0, 300);
  if (typeof patch.repo === "string") settings.repo = REPO_RE.test(patch.repo.trim()) ? patch.repo.trim() : "";
  if (typeof patch.pageUpdates === "boolean") settings.pageUpdates = patch.pageUpdates;
  if (typeof patch.appUpdates === "boolean") settings.appUpdates = patch.appUpdates;
  for (const [n, v] of Object.entries(keys)) if (v !== undefined) setKey(n, v);
  writeJson(FILES.settings, settings);
  buildMenu();
  if (mainWin) mainWin.loadFile(path.join(currentPage().dir, "console.html")); // reload so the console sees the new provider
  return publicSettings();
});
handle("settings:test", async (e, what) => {
  if (what === "search") {
    const out = [];
    for (const engine of ["web", "openalex", "gdelt"]) {
      try { const r = await engines.runSearch({ engine, query: "future of work", count: 3 }); out.push(`${engine}: ${r.count} results${r.note ? ` (${r.note})` : ""}`); }
      catch (err) { out.push(`${engine}: ${errMsg(err).slice(0, 160)}`); }
    }
    return out.join("\n");
  }
  const r = await llm.complete(settings, getKey, { messages: [{ role: "user", content: 'Reply with the JSON object {"ok": true}.' }], tier: "quick", json: true });
  return `${aiName() || "The AI provider"} answered using ${r.model}: ${r.text.slice(0, 80)}`;
});
handle("app:open-settings", () => openSettings());
handle("app:get-fixes", () => getLatestFixes(true));
// Sign in with OpenRouter: the browser opens, the person signs in and approves, and the new key arrives here.
// The suggested $10 credit limit on the new key is only a default; the person can change it on OpenRouter's page.
handle("openrouter:signin", async () => {
  const smokeOpen = process.env.FSD_SMOKE_DIR && process.env.FSD_OPENROUTER_BASE; // tests: "visit" the page without a browser
  const key = await openrouterAuth.signIn({
    base: llm.OPENROUTER_BASE, limit: 10,
    open: smokeOpen ? (url) => { fetch(url).catch(() => {}); } : (url) => shell.openExternal(url),
  });
  setKey("OPENROUTER_API_KEY", key);
  settings.provider = "openrouter";
  writeJson(FILES.settings, settings);
  buildMenu();
  if (mainWin) mainWin.loadFile(path.join(currentPage().dir, "console.html"));
  if (settingsWin) settingsWin.focus();
  return publicSettings();
});
handle("openrouter:cancel", () => { openrouterAuth.cancel(); return true; });

/* ---------- smoke test (npm run smoke): load the console, exercise the bridge, print a report, quit ---------- */
function smokeTest() {
  const errors = [];
  mainWin.webContents.on("console-message", (e, level, message) => { const lv = e && e.level !== undefined ? e.level : level; const msg = e && e.message !== undefined ? e.message : message; if (lv === "error" || lv === "warning" || lv >= 2) errors.push(String(msg).slice(0, 300)); });
  mainWin.webContents.once("did-finish-load", async () => {
    const js = `(async () => {
      const out = { title: document.title, desktop: !!(window.claude && window.claude.desktop), aiName: window.claude && window.claude.aiName };
      const db = await claude.use("db");
      await db.doc("smoke/t1").set({ a: 1, at: "2" }); await db.collection("smoke").doc("t2").set({ a: 2, at: "1" }); await db.doc("smoke/t1").update({ b: 3 });
      const got = await db.collection("smoke").orderBy("at", "desc").limit(5).get();
      out.db = got.docs.map(d => d.id + ":" + JSON.stringify(d.data())).join(" ");
      let fired = 0; const un = db.collection("smoke").onSnapshot(() => fired++); await new Promise(r => setTimeout(r, 50)); await db.doc("smoke/t2").delete(); await new Promise(r => setTimeout(r, 50)); un();
      out.snapshots = fired; await db.doc("smoke/t1").delete();
      out.sample = (await claude.use("sample")) ? "available" : "null (no AI key)";
      const mcp = await claude.use("mcp");
      out.status = (await mcp.callTool("Foresight Search", "status", {})).payload.engines.map(e => e.engine + (e.ready ? "+" : "-")).join(" ");
      try { const r = await mcp.callTool("Foresight Search", "search", { engine: "openalex", query: "future of masculinity", count: 3 }); out.openalex = r.payload.count + " results: " + (r.payload.results[0] || {}).title; } catch (e) { out.openalex = "ERR " + e.code + " " + e.message; }
      try { await mcp.callTool("Foresight Search", "search", { engine: "nope", query: "x" }); } catch (e) { out.badEngine = e.code; }
      try { await mcp.callTool("host:claude_browser", "navigate", {}); } catch (e) { out.browser = e.code; }
      try { await fetch("https://example.com"); out.csp = "fetch allowed (BAD)"; } catch { out.csp = "page network blocked"; }
      location.hash = "#silence"; await new Promise(r => setTimeout(r, 300));
      out.silenceTab = (document.getElementById("t-silence").innerText || "").slice(0, 80).replace(/\\s+/g, " ");
      location.hash = "#run"; await new Promise(r => setTimeout(r, 300));
      out.runTab = (document.getElementById("t-run").innerText || "").includes("Open Settings") ? "shows Open Settings" : "no settings prompt";
      if (${!!process.env.FSD_SMOKE_DEEP} && out.sample === "available") {
        // Full flow: brief -> map drivers -> auto-scan button -> hits in the store.
        const wait = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 500)); } return false; };
        await db.doc("briefs/current").set({ topic: "masculinity", synonyms: [], groups: ["scholarly", "gov", "builders"], langMode: "en", region: "world" });
        await new Promise(r => setTimeout(r, 500));
        location.hash = "#silence"; await new Promise(r => setTimeout(r, 300));
        document.getElementById("ngMap").click();
        await wait(() => /expected drivers mapped/.test(document.getElementById("t-silence").innerText), 20000);
        await new Promise(r => setTimeout(r, 1500)); out.mapped = ((await db.doc("briefs/current").get()).data().drivers || []).map(d => d.name).join(" | ");
        location.hash = "#run"; await new Promise(r => setTimeout(r, 300));
        const b = document.getElementById("budget"); b.value = "15";
        const btn = document.getElementById("startRun"); out.startEnabled = !btn.disabled; btn.click();
        await new Promise(r => setTimeout(r, 1500));
        await wait(() => !!document.getElementById("startRun"), 200000);
        const hits = await db.collection("hits").get();
        out.scanHits = hits.size; out.scanRun = (document.getElementById("t-run").innerText.match(/\\d+\\/\\d+ pages[^\\n]*/) || [""])[0];
        out.scanLog = [...document.querySelectorAll("#t-run tbody tr")].slice(0, 6).map(tr => [...tr.cells].map(c => c.innerText.trim()).join(" | ").slice(0, 140));
        location.hash = "#silence"; await new Promise(r => setTimeout(r, 300));
        out.verdicts = [...document.querySelectorAll("#t-silence article .vd")].map(e => e.innerText).join(", ");
      }
      return out;
    })()`;
    let report;
    try { report = await mainWin.webContents.executeJavaScript(js); } catch (e) { report = { error: errMsg(e) }; }
    await new Promise((r) => setTimeout(r, 400));
    if (process.env.FSD_OPENROUTER_BASE) {
      // Sign in with OpenRouter against the mock server, through the real Settings window, then test the AI.
      openSettings();
      await new Promise((r) => settingsWin.webContents.once("did-finish-load", r));
      const js2 = `(async () => {
        const wait = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 200)); } return null; };
        await wait(() => document.querySelector("input[name=prov]"), 5000);
        const o = { radios: [...document.querySelectorAll("input[name=prov]")].map(r => r.value + (r.checked ? "*" : "")).join(" ") };
        o.button = (document.getElementById("orSignIn") || {}).textContent;
        document.getElementById("orSignIn").click();
        o.status = await wait(() => /Connected|cancel|Couldn|didn|timed/i.test(document.getElementById("orStatus").textContent) && document.getElementById("orStatus").textContent, 20000);
        o.after = (document.getElementById("orSignIn") || {}).textContent;
        document.getElementById("testAi").click();
        o.test = await wait(() => { const t = document.getElementById("aiOut").textContent; return !/testing/i.test(t) && t; }, 20000);
        o.preset = (document.getElementById("preset") || {}).value; o.uses = (document.getElementById("uses") || {}).textContent;
        o.presetOptions = [...document.querySelectorAll("#preset option")].map(x => x.value).join(" ");
        document.getElementById("getFixes").click();
        o.fixes = await wait(() => { const t = document.getElementById("fixOut").textContent; return !/Checking/.test(t) && t; }, 30000);
        return o;
      })()`;
      try { report.openrouter = await settingsWin.webContents.executeJavaScript(js2); } catch (e) { report.openrouter = { error: errMsg(e) }; }
      report.openrouter.savedKey = getKey("OPENROUTER_API_KEY") ? "saved (" + (settings.keys.OPENROUTER_API_KEY.enc ? "encrypted" : "plain") + ")" : "none";
      report.openrouter.provider = settings.provider;
      report.openrouter.aiName = aiName();
    }
    process.stdout.write("SMOKE " + JSON.stringify({ report, errors, storeFile: fs.existsSync(FILES.store) }, null, 1) + "\n");
    app.quit();
  });
}

/* ---------- start ---------- */
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } });
  app.whenReady().then(async () => {
    buildMenu();
    createMain();
    if (process.env.FSD_SMOKE_DIR) { smokeTest(); return; }
    checkPageUpdate().catch(() => {}); // a newer console, if any, is used from the next launch
    if (!llmReady() && !getKey("BRAVE_API_KEY")) mainWin.webContents.once("did-finish-load", openSettings);
    checkAppUpdate(false);
    app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createMain(); });
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
