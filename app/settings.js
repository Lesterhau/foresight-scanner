// Settings window. Key fields start empty; leaving one empty keeps the saved key. "Remove" clears it.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KEY_HELP = {
  openai: ["platform.openai.com/api-keys", "https://platform.openai.com/api-keys"],
  gemini: ["aistudio.google.com/apikey", "https://aistudio.google.com/apikey"],
  anthropic: ["console.anthropic.com", "https://console.anthropic.com/settings/keys"],
};
const NAMES = { openrouter: "OpenRouter (easiest)", openai: "OpenAI (ChatGPT)", gemini: "Google Gemini", anthropic: "Anthropic (Claude)", compat: "Other (OpenAI-compatible)" };
let S = null, provider = "openai", models = {}, removed = new Set();

function readModels() {
  const q = document.querySelector("[data-model=quick]"), d = document.querySelector("[data-model=default]");
  if (q && d) models[provider] = { quick: q.value.trim(), default: d.value.trim() };
}
function renderProvider() {
  const p = S.providers[provider], m = models[provider] || {};
  const help = KEY_HELP[provider];
  const has = S.keys[p.key] && !removed.has(p.key);
  if (provider === "openrouter") {
    $("provFields").innerHTML = `
    <div class="signin">
      <p><b>One sign-in for GPT, Gemini, Claude and other models.</b> No API key to find or copy.</p>
      <ol>
        <li>Click the button. OpenRouter opens in your web browser.</li>
        <li>Sign in, or create a free account (you can use your Google account).</li>
        <li>Click <b>Authorize</b>. The app gets its own key and connects by itself.</li>
      </ol>
      <p class="hint">Scans are paid from your OpenRouter credit, which you add at <a href="https://openrouter.ai/settings/credits" target="_blank" rel="noopener">openrouter.ai/settings/credits</a>. The key the app gets has a suggested $10 spending limit, which you can change on OpenRouter's page before you approve.</p>
      <div class="row" style="margin-top:10px">
        <button type="button" class="primary" id="orSignIn">${has ? "Sign in again" : "Sign in with OpenRouter"}</button>
        <button type="button" id="orCancel" hidden>Cancel</button>
        <span id="orStatus" class="${has ? "saved" : "lead"}" role="status">${has ? "Connected ✓" : ""}</span>
      </div>
    </div>
    ${has ? `<button type="button" data-remove="${p.key}" style="margin-top:10px">Disconnect (remove the saved key)</button>` : ""}
    <details style="margin-top:12px"><summary>Already have an OpenRouter key? Paste it instead</summary>
      <label>OpenRouter API key<input type="password" data-key="${p.key}" autocomplete="off" placeholder="${has ? "Saved. Leave empty to keep it." : "sk-or-…"}"></label>
    </details>
    <details style="margin-top:8px"><summary>Choose models (optional)</summary>
      <div class="two"><label>Fast model<small>Tags each page of results.</small><input type="text" data-model="quick" value="${esc(m.quick || "")}" placeholder="${esc(p.models.quick)}" spellcheck="false"></label>
      <label>Main model<small>Maps drivers, translates, interprets.</small><input type="text" data-model="default" value="${esc(m.default || "")}" placeholder="${esc(p.models.default)}" spellcheck="false"></label></div>
      <p class="hint">Model names as listed at <a href="https://openrouter.ai/models" target="_blank" rel="noopener">openrouter.ai/models</a>, for example anthropic/claude-sonnet-4. Leave empty for the defaults shown.</p>
    </details>`;
    $("orSignIn").onclick = signInOpenRouter;
    $("orCancel").onclick = () => window.fsd.invoke("openrouter:cancel");
    return;
  }
  $("provFields").innerHTML = `
    ${provider === "compat" ? `<label>Base URL<small>For example OpenRouter (https://openrouter.ai/api/v1), Groq, or a local Ollama or LM Studio server (http://localhost:11434/v1).</small><input type="url" id="baseUrl" value="${esc(S.baseUrl)}" spellcheck="false"></label>` : ""}
    <label>${esc(NAMES[provider])} API key${provider === "compat" ? " (if needed)" : ""} <span class="saved">${S.keys[p.key] && !removed.has(p.key) ? "saved ✓" : ""}</span>
      ${help ? `<small>Create one at <a href="${help[1]}" target="_blank" rel="noopener">${help[0]}</a>.</small>` : ""}
      <input type="password" data-key="${p.key}" autocomplete="off" placeholder="${S.keys[p.key] && !removed.has(p.key) ? "Saved. Leave empty to keep it." : "Paste your key"}"></label>
    ${S.keys[p.key] && !removed.has(p.key) ? `<button type="button" data-remove="${p.key}" style="margin-top:6px">Remove saved key</button>` : ""}
    <div class="two"><label>Fast model<small>Tags each page of results.</small><input type="text" data-model="quick" value="${esc(m.quick || "")}" placeholder="${esc(p.models.quick || "model name")}" spellcheck="false"></label>
    <label>Main model<small>Maps drivers, translates, interprets.</small><input type="text" data-model="default" value="${esc(m.default || "")}" placeholder="${esc(p.models.default || "model name")}" spellcheck="false"></label></div>
    <p class="hint">Leave the model names empty to use the defaults shown.</p>`;
}
function markSaved() { document.querySelectorAll("[data-saved]").forEach((el) => { el.textContent = S.keys[el.dataset.saved] && !removed.has(el.dataset.saved) ? "saved ✓" : ""; }); }
async function load() {
  S = await window.fsd.invoke("settings:get");
  provider = S.provider; models = JSON.parse(JSON.stringify(S.models || {}));
  $("encNote").textContent = S.encrypted ? ", encrypted by your operating system" : "";
  if (!S.encrypted) $("encNote").insertAdjacentHTML("afterend", ' <b class="warn">(This system has no secure key store, so keys are saved unencrypted in the app data folder.)</b>');
  $("prov").innerHTML = Object.keys(S.providers).map((id) => `<label><input type="radio" name="prov" value="${id}" ${id === provider ? "checked" : ""}>${esc(NAMES[id] || id)}</label>`).join("");
  $("repo").value = S.repo || ""; $("pageUpdates").checked = !!S.pageUpdates; $("appUpdates").checked = !!S.appUpdates;
  $("ver").textContent = `App version ${S.version} · console version ${S.pageVersion} · data folder: ${S.dataDir}`;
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
    if (!quiet) $("status").textContent = "Saved. The console has reloaded with these settings.";
  } catch (e) { $("status").textContent = "Couldn't save the settings."; }
  $("save").disabled = false;
}
const cleanErr = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, "").replace(/^\[\w+\]\s*/, "");
async function signInOpenRouter() {
  readModels();
  $("orSignIn").disabled = true; $("orCancel").hidden = false;
  $("orStatus").className = "lead"; $("orStatus").textContent = "Finish signing in in your web browser…";
  try {
    await window.fsd.invoke("settings:set", collect()); // keep anything already typed on this page
    S = await window.fsd.invoke("openrouter:signin");
    provider = "openrouter"; removed.clear();
    document.querySelectorAll("input[name=prov]").forEach((r) => { r.checked = r.value === "openrouter"; });
    renderProvider(); markSaved();
    $("orStatus").className = "saved"; $("orStatus").textContent = "Connected ✓";
    $("status").textContent = "Signed in to OpenRouter. The console has reloaded and is ready to scan.";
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
document.addEventListener("change", (e) => { if (e.target.name === "prov") { readModels(); provider = e.target.value; renderProvider(); } });
document.addEventListener("click", (e) => { const r = e.target.closest("[data-remove]"); if (r) { removed.add(r.dataset.remove); renderProvider(); markSaved(); $("status").textContent = "Click Save to remove the key."; } });
$("save").onclick = () => save(false);
$("testAi").onclick = () => test("ai", $("aiOut"), $("testAi"));
$("testSearch").onclick = () => test("search", $("searchOut"), $("testSearch"));
load();
