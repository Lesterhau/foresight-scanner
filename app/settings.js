// Settings window. Key fields start empty; leaving one empty keeps the saved key. "Remove" clears it.
// Written for people who have never handled an API key: every step says where to click.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text || url.replace(/^https:\/\//, "")}</a>`;
const NAMES = { openrouter: "OpenRouter", openai: "OpenAI (ChatGPT)", gemini: "Google Gemini", anthropic: "Anthropic (Claude)", compat: "Other / advanced" };
const SUBS = { openrouter: "recommended · no key to copy", openai: "I have an OpenAI key", gemini: "I have a Google AI key", anthropic: "I have an Anthropic key", compat: "Groq, Ollama, LM Studio…" };
// How to get a key, step by step, for people who have never done it.
const KEY_STEPS = {
  openai: [
    `Go to ${link("https://platform.openai.com/api-keys")} and sign in. Your ChatGPT login works.`,
    `Add a payment method under <b>Settings → Billing</b> and buy a few dollars of credit. This is separate from ChatGPT Plus.`,
    `Back on the API keys page, click <b>Create new secret key</b>, name it "Ansoff", and click <b>Create secret key</b>.`,
    `Click <b>Copy</b> and paste the key in the box below right away. OpenAI shows it only once.`,
  ],
  gemini: [
    `Go to ${link("https://aistudio.google.com/apikey")} and sign in with your Google account.`,
    `Click <b>Create API key</b> (if it asks for a project, let it create one).`,
    `Copy the key and paste it in the box below.`,
    `Google may give some free use; for regular scans you may need to turn on billing. The page tells you if so.`,
  ],
  anthropic: [
    `Go to ${link("https://console.anthropic.com/")} and sign in or create an account. This is separate from a Claude Pro subscription.`,
    `Buy a few dollars of credit under <b>Settings → Billing</b>.`,
    `Open <b>Settings → API keys</b>, click <b>Create key</b>, and name it "Ansoff".`,
    `Copy the key and paste it in the box below right away. Anthropic shows it only once.`,
  ],
};
const KEY_WARNING = `<p class="keywarn"><b>Keep your key secret.</b> It works like a password that can spend your money. Never share it, post it, email it, or paste it into ChatGPT or any other AI chat. Paste it only into this window.</p>`;
const PRESET_LABELS = {
  recommended: "Recommended: good results at a moderate cost",
  budget: "Lowest cost: fine for big scans, a little less careful",
  best: "Best quality: most careful, costs several times more",
  custom: "I'll type the model names myself",
};
let S = null, provider = "openrouter", models = {}, removed = new Set();

/* ---------- which models ---------- */
const presetsOf = (id) => (S.providers[id] && S.providers[id].presets) || {};
function choiceOf(id) {
  const m = models[id] || {}, sets = presetsOf(id);
  if (m.preset && sets[m.preset]) return m.preset;
  if ((m.quick || m.default) && !m.preset) return "custom";
  return sets.recommended ? "recommended" : "custom";
}
function modelPicker() {
  const sets = presetsOf(provider), choice = choiceOf(provider), m = models[provider] || {};
  const ids = [...["recommended", "budget", "best"].filter((k) => sets[k]), "custom"];
  const rec = sets.recommended || {};
  const custom = `<div class="two" id="customModels" ${choice === "custom" ? "" : "hidden"}>
      <label>Quick model<small>Tags each page of results. Many small jobs, so pick a cheap one.</small><input type="text" data-model="quick" value="${esc(m.preset ? "" : m.quick || "")}" placeholder="${esc(rec.quick ? "for example " + rec.quick : "model name")}" spellcheck="false"></label>
      <label>Main model<small>Maps drivers, translates and interprets.</small><input type="text" data-model="default" value="${esc(m.preset ? "" : m.default || "")}" placeholder="${esc(rec.default ? "for example " + rec.default : "model name")}" spellcheck="false"></label>
    </div>
    ${provider === "openrouter" ? `<p class="hint" id="customHint" ${choice === "custom" ? "" : "hidden"}>Copy the exact names from ${link("https://openrouter.ai/models")}. A wrong or retired name makes scans fail with a message saying so.</p>` : ""}`;
  if (ids.length === 1) return `<label>Which models</label>${custom.replace(" hidden", "")}`;
  return `<label>Which models
      <select id="preset">${ids.map((k) => `<option value="${k}" ${k === choice ? "selected" : ""}>${esc(PRESET_LABELS[k])}</option>`).join("")}</select></label>
    <p class="uses" id="uses"></p>
    ${custom}`;
}
function showUses() {
  const sel = $("preset"); if (!sel) return;
  const p = presetsOf(provider)[sel.value];
  $("uses").textContent = p ? `Uses ${p.quick} for quick tagging and ${p.default} for the main analysis.` : "";
  $("customModels").hidden = sel.value !== "custom";
  if ($("customHint")) $("customHint").hidden = sel.value !== "custom";
}
function readModels() {
  const sel = $("preset"), q = document.querySelector("[data-model=quick]"), d = document.querySelector("[data-model=default]");
  if (sel && sel.value !== "custom") models[provider] = { preset: sel.value };
  else if (q && d) models[provider] = { quick: q.value.trim(), default: d.value.trim() };
}

/* ---------- the provider panel ---------- */
function renderProvider() {
  const p = S.providers[provider];
  const has = S.keys[p.key] && !removed.has(p.key);
  if (provider === "openrouter") {
    $("provFields").innerHTML = `
    <div class="signin">
      <p><b>No key to copy.</b> You sign in on OpenRouter's website and Ansoff connects by itself. One account gives you AI models from OpenAI, Google, Anthropic and others.</p>
      <ol>
        <li>Click the button below. OpenRouter opens in your web browser.</li>
        <li>Sign in, or create a free account (you can use your Google account).</li>
        <li>Click <b>Authorize</b>. Come back here: it says <b>Connected ✓</b>.</li>
        <li>Add credit at ${link("https://openrouter.ai/settings/credits")}. $5 is plenty to start.</li>
      </ol>
      <div class="row" style="margin-top:10px">
        <button type="button" class="primary" id="orSignIn">${has ? "Sign in again" : "Sign in with OpenRouter"}</button>
        <button type="button" id="orCancel" hidden>Cancel</button>
        <span id="orStatus" class="${has ? "saved" : "lead"}" role="status">${has ? "Connected ✓" : ""}</span>
      </div>
    </div>
    <p class="cost"><b>Is it free?</b> Making the account is free, and there's no subscription. You add credit ahead of time and each scan uses a little of it (OpenRouter adds a small fee when you buy credit). The app's connection stops at $10 of spending unless you change that on OpenRouter's approval page. Your ${link("https://openrouter.ai/activity", "activity page")} shows what each scan cost.</p>
    ${has ? `<button type="button" data-remove="${p.key}" style="margin-top:6px">Disconnect (remove the saved key)</button>` : ""}
    ${modelPicker()}
    <details class="how" style="margin-top:12px"><summary>Already have an OpenRouter key? Paste it instead</summary>
      ${KEY_WARNING}
      <label>OpenRouter API key<input type="password" data-key="${p.key}" autocomplete="off" placeholder="${has ? "Saved. Leave empty to keep it." : "Paste your key (starts with sk-or-)"}"></label>
    </details>`;
    $("orSignIn").onclick = signInOpenRouter;
    $("orCancel").onclick = () => window.fsd.invoke("openrouter:cancel");
  } else {
    const steps = KEY_STEPS[provider];
    $("provFields").innerHTML = `
    ${provider === "compat" ? `<p class="hint" style="margin-top:12px">For people who run their own AI or use another service that works like OpenAI's.</p><label>Base URL<small>For example https://api.groq.com/openai/v1, or a local Ollama or LM Studio server (http://localhost:11434/v1).</small><input type="url" id="baseUrl" value="${esc(S.baseUrl)}" spellcheck="false"></label>` : ""}
    ${steps ? `<details class="how" ${has ? "" : "open"}><summary>How do I get a key?</summary><ol>${steps.map((x) => `<li>${x}</li>`).join("")}</ol></details>` : ""}
    ${KEY_WARNING}
    <label>${esc(NAMES[provider])} API key${provider === "compat" ? " (if your service needs one)" : ""} <span class="saved">${has ? "saved ✓" : ""}</span>
      <input type="password" data-key="${p.key}" autocomplete="off" placeholder="${has ? "Saved. Leave empty to keep it." : "Paste your key here"}"></label>
    ${has ? `<button type="button" data-remove="${p.key}" style="margin-top:6px">Remove saved key</button>` : ""}
    ${modelPicker()}`;
  }
  const sel = $("preset"); if (sel) { sel.onchange = showUses; showUses(); }
}
function markSaved() { document.querySelectorAll("[data-saved]").forEach((el) => { el.textContent = S.keys[el.dataset.saved] && !removed.has(el.dataset.saved) ? "saved ✓" : ""; }); }
async function load() {
  S = await window.fsd.invoke("settings:get");
  provider = S.provider; models = JSON.parse(JSON.stringify(S.models || {}));
  $("encNote").textContent = S.encrypted ? ", locked by your computer's own password store" : "";
  if (!S.encrypted) $("encNote").insertAdjacentHTML("afterend", ' <b class="warn">(This computer has no secure key store, so keys are saved unencrypted in the app data folder.)</b>');
  $("prov").innerHTML = Object.keys(S.providers).map((id) => `<label><input type="radio" name="prov" value="${id}" ${id === provider ? "checked" : ""}>${esc(NAMES[id] || id)}<small>${esc(SUBS[id] || "")}</small></label>`).join("");
  $("repo").value = S.repo || ""; $("pageUpdates").checked = !!S.pageUpdates; $("appUpdates").checked = !!S.appUpdates;
  $("ver").textContent = `App version ${S.version} · scanning page version ${S.pageVersion} · data folder: ${S.dataDir}`;
  renderProvider(); markSaved();
}
function collect() {
  readModels();
  const keys = {};
  document.querySelectorAll("[data-key]").forEach((i) => { if (i.value.trim()) keys[i.dataset.key] = i.value.trim(); });
  for (const k of removed) if (!keys[k]) keys[k] = "";
  const patch = { provider, models, repo: $("repo").value.trim(), pageUpdates: $("pageUpdates").checked, appUpdates: $("appUpdates").checked };
  const b = $("baseUrl"); if (b) patch.baseUrl = b.value.trim();
  return { patch, keys };
}
async function save(quiet) {
  $("save").disabled = true;
  try {
    S = await window.fsd.invoke("settings:set", collect());
    removed.clear(); document.querySelectorAll("[data-key]").forEach((i) => { i.value = ""; });
    renderProvider(); markSaved();
    if (!quiet) $("status").textContent = "Saved. The main window has reloaded with these settings.";
  } catch (e) { $("status").textContent = "Couldn't save the settings."; }
  $("save").disabled = false;
}
const cleanErr = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, "").replace(/^\[\w+\]\s*/, "");
async function signInOpenRouter() {
  $("orSignIn").disabled = true; $("orCancel").hidden = false;
  $("orStatus").className = "lead"; $("orStatus").textContent = "Finish signing in in your web browser…";
  try {
    await window.fsd.invoke("settings:set", collect()); // keep anything already chosen on this page
    S = await window.fsd.invoke("openrouter:signin");
    provider = "openrouter"; removed.clear();
    document.querySelectorAll("input[name=prov]").forEach((r) => { r.checked = r.value === "openrouter"; });
    renderProvider(); markSaved();
    $("orStatus").className = "saved"; $("orStatus").textContent = "Connected ✓";
    $("status").textContent = "Signed in to OpenRouter. Add credit if you haven't yet, then you're ready to scan.";
  } catch (e) {
    $("orSignIn").disabled = false; $("orCancel").hidden = true;
    $("orStatus").className = "warn"; $("orStatus").textContent = /cancelled/i.test(String(e.message)) ? "Sign-in cancelled." : cleanErr(e);
  }
}
async function test(what, out, btn) {
  btn.disabled = true; out.hidden = false; out.textContent = "Saving and testing…";
  await save(true);
  try { out.textContent = await window.fsd.invoke("settings:test", what); }
  catch (e) { out.textContent = cleanErr(e); }
  btn.disabled = false;
}
async function getFixes() {
  const btn = $("getFixes"), out = $("fixOut");
  btn.disabled = true; out.hidden = false; out.textContent = "Checking for fixes… (a new app version can take a minute to download)";
  try { out.textContent = await window.fsd.invoke("app:get-fixes"); S = await window.fsd.invoke("settings:get"); $("pageUpdates").checked = !!S.pageUpdates; $("ver").textContent = `App version ${S.version} · scanning page version ${S.pageVersion} · data folder: ${S.dataDir}`; }
  catch (e) { out.textContent = cleanErr(e); }
  btn.disabled = false;
}
document.addEventListener("change", (e) => { if (e.target.name === "prov") { readModels(); provider = e.target.value; renderProvider(); } });
document.addEventListener("click", (e) => { const r = e.target.closest("[data-remove]"); if (r) { removed.add(r.dataset.remove); renderProvider(); markSaved(); $("status").textContent = "Click Save to remove the key."; } });
$("save").onclick = () => save(false);
$("testAi").onclick = () => test("ai", $("aiOut"), $("testAi"));
$("testSearch").onclick = () => test("search", $("searchOut"), $("testSearch"));
$("getFixes").onclick = getFixes;
load();
