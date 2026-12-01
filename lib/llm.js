// One "complete" call over several AI providers, each used with the person's own API key.
// Errors carry a bracketed code the page understands: [not_granted], [rate_limited], [not_configured], [failed].

// OpenRouter is first: one sign-in gives access to GPT, Gemini, Claude and others, with no key to copy.
// FSD_OPENROUTER_BASE points sign-in and calls at a local mock server during tests.
const OPENROUTER_BASE = (process.env.FSD_SMOKE_DIR && process.env.FSD_OPENROUTER_BASE) || "https://openrouter.ai";
const PROVIDERS = {
  openrouter: { label: "OpenRouter", key: "OPENROUTER_API_KEY", models: { quick: "google/gemini-2.5-flash", default: "openai/gpt-4.1" } },
  openai: { label: "ChatGPT (OpenAI)", key: "OPENAI_API_KEY", models: { quick: "gpt-4.1-mini", default: "gpt-4.1" } },
  gemini: { label: "Gemini", key: "GEMINI_API_KEY", models: { quick: "gemini-2.5-flash", default: "gemini-2.5-pro" } },
  anthropic: { label: "Claude", key: "ANTHROPIC_API_KEY", models: { quick: "claude-haiku-5-5", default: "claude-sonnet-5-5" } },
  compat: { label: "your AI model", key: "COMPAT_API_KEY", models: { quick: "", default: "" }, keyOptional: true },
};
const TIMEOUT_MS = 180000;
const MAX_TOKENS = 8192;

const fail = (code, msg) => Object.assign(new Error(`[${code}] ${msg}`), { code });

function modelFor(settings, tier) {
  const p = PROVIDERS[settings.provider];
  const t = tier === "quick" ? "quick" : "default";
  const m = (settings.models && settings.models[settings.provider]) || {};
  return (m[t] || "").trim() || (m.default || "").trim() || p.models[t] || p.models.default;
}

async function post(url, headers, body) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch (e) { throw fail("failed", e.name === "TimeoutError" ? "The AI provider took too long to answer." : `Couldn't reach the AI provider (${e.message}).`); }
  const text = await r.text();
  if (r.status === 401 || r.status === 403) throw fail("not_granted", "The AI provider rejected the API key. Check it in Settings.");
  if (r.status === 429) throw fail("rate_limited", "The AI provider is rate-limiting this key, or its credit has run out.");
  if (!r.ok) { let m = text; try { const j = JSON.parse(text); m = (j.error && (j.error.message || j.error)) || m; } catch {} throw fail("failed", `AI provider error ${r.status}: ${String(m).slice(0, 300)}`); }
  try { return JSON.parse(text); } catch { throw fail("failed", "The AI provider sent a reply that wasn't JSON."); }
}

// messages: [{role:"user"|"assistant", content:string}]
async function complete(settings, getKey, { messages, tier, json }) {
  const p = PROVIDERS[settings.provider];
  if (!p) throw fail("not_configured", "Choose an AI provider in Settings.");
  const key = getKey(p.key);
  if (!key && !p.keyOptional) throw fail("not_configured", `Add your ${p.label} API key in Settings.`);
  const model = modelFor(settings, tier);
  if (!model) throw fail("not_configured", "Enter a model name in Settings.");
  const msgs = (messages || []).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") }));
  if (json && msgs.length) msgs[msgs.length - 1].content += "\n\nReply with valid JSON only, no commentary and no code fences.";

  if (settings.provider === "anthropic") {
    const d = await post("https://api.anthropic.com/v1/messages", { "x-api-key": key, "anthropic-version": "2023-06-01" }, { model, max_tokens: MAX_TOKENS, messages: msgs });
    return { text: (d.content || []).filter((c) => c.type === "text").map((c) => c.text).join(""), truncated: d.stop_reason === "max_tokens", model };
  }
  if (settings.provider === "gemini") {
    const body = { contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: MAX_TOKENS, ...(json ? { responseMimeType: "application/json" } : {}) } };
    const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, body);
    const c = (d.candidates || [])[0] || {};
    if (!c.content && d.promptFeedback && d.promptFeedback.blockReason) throw fail("failed", `Gemini blocked the request (${d.promptFeedback.blockReason}).`);
    return { text: ((c.content && c.content.parts) || []).map((x) => x.text || "").join(""), truncated: c.finishReason === "MAX_TOKENS", model };
  }
  // OpenAI and OpenAI-compatible endpoints (OpenRouter, Groq, Ollama, LM Studio, ...)
  const compat = settings.provider === "compat", router = settings.provider === "openrouter";
  let base = router ? `${OPENROUTER_BASE}/api/v1` : compat ? String(settings.baseUrl || "").trim().replace(/\/+$/, "") : "https://api.openai.com/v1";
  if (!/^https?:\/\//i.test(base)) throw fail("not_configured", "Enter the base URL of your OpenAI-compatible endpoint in Settings.");
  const body = { model, messages: msgs, ...(compat || router ? { max_tokens: MAX_TOKENS } : { max_completion_tokens: MAX_TOKENS }) };
  const headers = key ? { Authorization: `Bearer ${key}` } : {};
  if (router) Object.assign(headers, { "X-Title": "Foresight Scanner" });
  let d;
  try { d = await post(`${base}/chat/completions`, headers, body); }
  catch (e) {
    // OpenRouter answers 402 when the account has no credit left.
    if (router && /error 402/.test(e.message)) throw fail("rate_limited", "Your OpenRouter account is out of credit. Add credit at openrouter.ai/settings/credits.");
    throw e;
  }
  const c = (d.choices || [])[0] || {};
  return { text: (c.message && c.message.content) || "", truncated: c.finish_reason === "length", model };
}

module.exports = { PROVIDERS, OPENROUTER_BASE, complete, modelFor };
