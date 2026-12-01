// "Sign in with OpenRouter": OAuth PKCE with a one-time callback server on this computer.
// The person signs in on openrouter.ai in their browser; OpenRouter creates an API key for this app
// and the app receives it directly, so nobody has to find, copy or paste a key.
// Docs: https://openrouter.ai/docs/use-cases/oauth-pkce
const http = require("http");
const crypto = require("crypto");

const TIMEOUT_MS = 10 * 60 * 1000; // OpenRouter's authorization codes expire after 10 minutes
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:520px;margin:60px auto;padding:0 16px;color:#1d1c1a;background:#f6f4ef">
<h1 style="font-size:22px">${title}</h1><p>${body}</p></body>`;

let current = null; // only one sign-in at a time

function cancel() { if (current) current.finish(new Error("[cancelled] Sign-in was cancelled.")); }

// base: "https://openrouter.ai". open(url): opens the person's browser. Resolves with the new API key.
function signIn({ base, open, limit, label = "Foresight Scanner" }) {
  cancel();
  return new Promise((resolve, reject) => {
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));
    const servers = [];
    let done = false, timer = null;
    const finish = (err, key) => {
      if (done) return; done = true;
      clearTimeout(timer);
      for (const s of servers) { try { s.close(); s.closeAllConnections && s.closeAllConnections(); } catch {} }
      if (current && current.finish === finish) current = null;
      err ? reject(err) : resolve(key);
    };
    current = { finish };

    const onRequest = async (req, res) => {
      const u = new URL(req.url, "http://localhost");
      if (u.pathname !== "/callback") { res.writeHead(404).end(); return; }
      const code = u.searchParams.get("code");
      if (!code) { res.writeHead(400, { "Content-Type": "text/html" }).end(page("Sign-in didn't finish", "No authorization came back from OpenRouter. Go back to Foresight Scanner and try again.")); finish(new Error("[not_granted] OpenRouter sign-in was declined or didn't finish.")); return; }
      if (u.searchParams.get("state") !== state) { res.writeHead(400, { "Content-Type": "text/html" }).end(page("Sign-in didn't match", "This sign-in link doesn't belong to the current request. Go back to Foresight Scanner and try again.")); return; }
      try {
        const r = await fetch(`${base}/api/v1/auth/keys`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }), signal: AbortSignal.timeout(30000) });
        const text = await r.text();
        let key = ""; try { key = JSON.parse(text).key || ""; } catch {}
        if (!r.ok || !key) throw new Error(`OpenRouter didn't issue a key (HTTP ${r.status}).`);
        res.writeHead(200, { "Content-Type": "text/html" }).end(page("You're signed in", "Foresight Scanner is now connected to your OpenRouter account. You can close this tab and go back to the app."));
        finish(null, key);
      } catch (e) {
        res.writeHead(502, { "Content-Type": "text/html" }).end(page("Sign-in didn't finish", "OpenRouter didn't complete the connection. Go back to Foresight Scanner and try again."));
        finish(new Error(`[failed] ${e.message}`));
      }
    };

    // Listen on this computer only. "localhost" can resolve to 127.0.0.1 or ::1, so take the same port on both.
    const v4 = http.createServer(onRequest);
    servers.push(v4);
    v4.on("error", (e) => finish(new Error(`[failed] Couldn't start the sign-in listener (${e.message}).`)));
    v4.listen(0, "127.0.0.1", () => {
      const port = v4.address().port;
      const v6 = http.createServer(onRequest);
      v6.on("error", () => {}); // no IPv6 loopback on this machine: fine
      v6.listen(port, "::1", () => servers.push(v6));
      const q = new URLSearchParams({ callback_url: `http://localhost:${port}/callback`, code_challenge: challenge, code_challenge_method: "S256", state, key_label: label });
      if (limit) q.set("limit", String(limit));
      timer = setTimeout(() => finish(new Error("[failed] Sign-in timed out after 10 minutes. Try again.")), TIMEOUT_MS);
      Promise.resolve(open(`${base}/auth?${q}`)).catch((e) => finish(new Error(`[failed] Couldn't open your browser (${e.message}).`)));
    });
  });
}

module.exports = { signIn, cancel };
