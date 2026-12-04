// Offline checks: syntax of every script, the console page script, and the AI provider request/response handling (mocked network).
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
let failed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log("ok   " + name)).catch((e) => { failed++; console.log("FAIL " + name + ": " + e.message); });

(async () => {
  for (const f of ["main.js", "preload.js", "lib/engines.js", "lib/llm.js", "app/shim.js", "app/settings.js", "lib/openrouter-auth.js", "scripts/sync-page.js"])
    await ok("syntax " + f, () => execFileSync(process.execPath, ["--check", path.join(root, f)]));
  await ok("console page script parses", () => {
    const html = fs.readFileSync(path.join(root, "app", "console.html"), "utf8");
    const scripts = [...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert(scripts.length, "no inline script"); scripts.forEach((s) => new Function(s));
    assert(html.indexOf('src="shim.js"') < html.indexOf("<script>"), "shim must load before the page script");
  });

  const llm = require("../lib/llm");
  const calls = [];
  const reply = { openai: { choices: [{ message: { content: '[{"a":1}]' }, finish_reason: "stop" }] }, gemini: { candidates: [{ content: { parts: [{ text: "[1]" }] }, finishReason: "STOP" }] }, anthropic: { content: [{ type: "text", text: "hi" }], stop_reason: "end_turn" } };
  let next = null;
  global.fetch = async (url, opts) => { calls.push({ url, opts }); const r = next || { status: 200, body: JSON.stringify(reply[calls.provider]) }; return { ok: r.status < 300, status: r.status, text: async () => r.body }; };
  const keys = { OPENAI_API_KEY: "sk-test", GEMINI_API_KEY: "g-test", ANTHROPIC_API_KEY: "a-test" };
  const get = (n) => keys[n] || "";
  for (const provider of ["openai", "gemini", "anthropic"]) {
    await ok(`llm ${provider} request and reply`, async () => {
      calls.length = 0; calls.provider = provider; next = null;
      const r = await llm.complete({ provider, models: {} }, get, { messages: [{ role: "user", content: "hello" }], tier: "quick", json: true });
      const c = calls[0], body = JSON.parse(c.opts.body);
      if (provider === "openai") { assert(c.url.endsWith("/chat/completions")); assert.equal(c.opts.headers.Authorization, "Bearer sk-test"); assert.equal(body.model, "gpt-5.6-luna"); assert(body.messages[0].content.includes("JSON")); assert.equal(r.text, '[{"a":1}]'); }
      if (provider === "gemini") { assert(c.url.includes("gemini-3.5-flash-lite:generateContent")); assert.equal(c.opts.headers["x-goog-api-key"], "g-test"); assert.equal(body.generationConfig.responseMimeType, "application/json"); assert.equal(r.text, "[1]"); }
      if (provider === "anthropic") { assert.equal(c.url, "https://api.anthropic.com/v1/messages"); assert.equal(c.opts.headers["x-api-key"], "a-test"); assert.equal(body.model, "claude-haiku-5-5"); assert.equal(r.text, "hi"); }
    });
  }
  await ok("llm compat uses base URL and custom model", async () => {
    calls.length = 0; calls.provider = "openai";
    await llm.complete({ provider: "compat", baseUrl: "http://localhost:11434/v1/", models: { compat: { default: "llama3.1" } } }, get, { messages: [{ role: "user", content: "x" }] });
    assert.equal(calls[0].url, "http://localhost:11434/v1/chat/completions"); assert.equal(JSON.parse(calls[0].opts.body).model, "llama3.1"); assert(!calls[0].opts.headers.Authorization);
  });
  await ok("llm maps 401 and 429 to page error codes", async () => {
    next = { status: 401, body: "{}" }; await assert.rejects(llm.complete({ provider: "openai" }, get, { messages: [] }), /\[not_granted\]/);
    next = { status: 429, body: "{}" }; await assert.rejects(llm.complete({ provider: "openai" }, get, { messages: [] }), /\[rate_limited\]/);
    next = null;
  });
  await ok("model choices: recommended by default, presets, custom names", () => {
    const m = (models, tier) => llm.modelFor({ provider: "openrouter", models: { openrouter: models } }, tier);
    assert.equal(m(undefined, "quick"), "anthropic/claude-haiku-5.5");
    assert.equal(m(undefined, "default"), "anthropic/claude-sonnet-5.5");
    assert.equal(m({ preset: "budget" }, "quick"), "deepseek/deepseek-v4.1-flash");
    assert.equal(m({ preset: "best" }, "default"), "anthropic/claude-opus-5.5");
    assert.equal(m({ quick: "x/y", default: "x/z" }, "quick"), "x/y");
    assert.equal(m({ quick: "", default: "" }, "default"), "anthropic/claude-sonnet-5.5");
  });
  await ok("app/models.json is valid and matches the built-in choices", () => {
    const file = JSON.parse(fs.readFileSync(path.join(root, "app", "models.json"), "utf8"));
    const before = JSON.stringify(llm.presets());
    assert(llm.setPresets(file)); assert.equal(JSON.stringify(llm.presets()), before);
    llm.setPresets({ presets: { openrouter: { recommended: { quick: "bad model name!", default: "<x>" } } } });
    assert.equal(llm.presets().openrouter.recommended.quick, "anthropic/claude-haiku-5.5");
    llm.setPresets(file);
  });
  await ok("a retired model gets a plain explanation", async () => {
    next = { status: 400, body: JSON.stringify({ error: { message: "google/gemini-2.5-flash is not a valid model ID" } }) };
    await assert.rejects(llm.complete({ provider: "openrouter", models: {} }, () => "k", { messages: [{ role: "user", content: "x" }] }), /isn't available.*Recommended/);
    next = null;
  });
  await ok("llm without a key says to add one", () => assert.rejects(llm.complete({ provider: "gemini" }, () => "", { messages: [] }), /\[not_configured\]/));

  const engines = require("../lib/engines");
  await ok("engines take keys from the app", () => {
    engines.setKeySource((n) => (n === "BRAVE_API_KEY" ? "x" : ""));
    assert(engines.status().engines.find((e) => e.engine === "web").ready);
    engines.setKeySource(() => "");
    assert(!engines.status().engines.find((e) => e.engine === "web").ready);
  });
  console.log(failed ? `${failed} check(s) failed` : "all checks passed");
  process.exitCode = failed ? 1 : 0;
})();
