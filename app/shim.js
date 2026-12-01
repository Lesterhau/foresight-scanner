// Gives the console the same window.claude interface it has inside Claude, backed by the desktop app:
// db -> a local JSON file, sample -> the AI provider you chose, mcp "Foresight Search" -> search engines with your keys,
// downloads -> a save dialog, user -> you.
(function () {
  "use strict";
  const F = window.fsd;
  if (!F) return;
  const SEARCH_SERVER = "Foresight Search";

  const err = (code, message) => Object.assign(new Error(message || code), { code });
  // ipc errors arrive as "Error invoking remote method 'x': Error: [code] message"
  function fromIpc(e, fallback) {
    const raw = String((e && e.message) || e || "");
    const msg = raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, "");
    const m = msg.match(/^\[(\w+)\]\s*([\s\S]*)$/);
    return m ? err(m[1], m[2]) : err(fallback || "failed", msg);
  }
  const call = (ch, arg, fallback) => F.invoke(ch, arg).catch((e) => { throw fromIpc(e, fallback); });
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  /* ---------- db: documents keyed by path ("hits/h123"), saved to store.json ---------- */
  let data = {};
  const ready = call("store:load").then((d) => { data = d && typeof d === "object" ? d : {}; }).catch(() => { data = {}; });
  let saveTimer = null;
  function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => call("store:save", data).catch(() => {}), 250); }
  window.addEventListener("beforeunload", () => { if (saveTimer) { clearTimeout(saveTimer); F.invoke("store:save", data); } });

  const depth = (p) => p.split("/").length;
  const inCol = (key, col) => key.startsWith(col + "/") && depth(key) === depth(col) + 1;
  const meta = { hasPendingWrites: false, fromCache: false };
  const listeners = new Set();
  function docSnap(path) { const d = data[path]; return { id: path.split("/").pop(), exists: d !== undefined, data: () => clone(d), metadata: meta }; }
  const OPS = { "==": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b,
    "in": (a, b) => Array.isArray(b) && b.includes(a), "array-contains": (a, b) => Array.isArray(a) && a.includes(b) };
  function colSnap(col, q) {
    let docs = Object.keys(data).filter((k) => inCol(k, col)).map((k) => ({ id: k.slice(col.length + 1), _d: data[k] }));
    for (const [f, op, v] of q.where) docs = docs.filter((d) => (OPS[op] || (() => true))(d._d[f], v));
    for (const [f, dir] of [...q.order].reverse()) docs.sort((a, b) => { const x = a._d[f], y = b._d[f]; const c = x === y ? 0 : x === undefined ? 1 : y === undefined ? -1 : x < y ? -1 : 1; return dir === "desc" ? -c : c; });
    if (q.limit) docs = docs.slice(0, q.limit);
    const out = docs.map((d) => ({ id: d.id, exists: true, data: () => clone(d._d), metadata: meta }));
    return { docs: out, size: out.length, empty: !out.length, metadata: meta, forEach: (fn) => out.forEach(fn) };
  }
  function fire(l) {
    if (l.queued) return; l.queued = true;
    queueMicrotask(() => { l.queued = false; if (!listeners.has(l)) return; try { l.cb(l.kind === "doc" ? docSnap(l.path) : colSnap(l.path, l.q)); } catch (e) { console.error(e); } });
  }
  function changed(path) { persist(); for (const l of listeners) if ((l.kind === "doc" && l.path === path) || (l.kind === "col" && inCol(path, l.path))) fire(l); }
  function listen(l) { listeners.add(l); ready.then(() => fire(l)); return () => listeners.delete(l); }
  function checkPath(path, wantDoc) {
    const p = String(path || "").replace(/^\/+|\/+$/g, "");
    if (!p || p.split("/").some((s) => !s) || (depth(p) % 2 === 0) !== wantDoc) throw err("invalid_argument", `Bad ${wantDoc ? "document" : "collection"} path: ${path}`);
    return p;
  }
  function docRef(path) {
    path = checkPath(path, true);
    return {
      id: path.split("/").pop(), path,
      get: async () => { await ready; return docSnap(path); },
      set: async (value, opts) => { await ready; const v = clone(value) || {}; data[path] = opts && opts.merge && data[path] ? Object.assign({}, data[path], v) : v; changed(path); },
      update: async (patch) => { await ready; if (data[path] === undefined) throw err("not_found", "No such document"); data[path] = Object.assign({}, data[path], clone(patch)); changed(path); },
      delete: async () => { await ready; if (data[path] !== undefined) { delete data[path]; changed(path); } },
      onSnapshot: (cb) => listen({ kind: "doc", path, cb }),
    };
  }
  function colRef(path, q = { where: [], order: [], limit: 0 }) {
    path = checkPath(path, false);
    const next = (patch) => colRef(path, Object.assign({}, q, patch));
    return {
      id: path.split("/").pop(), path,
      doc: (id) => docRef(`${path}/${id || Math.random().toString(36).slice(2, 12)}`),
      add: async (value) => { const r = docRef(`${path}/${Math.random().toString(36).slice(2, 12)}`); await r.set(value); return r; },
      where: (f, op, v) => next({ where: [...q.where, [f, op, v]] }),
      orderBy: (f, dir) => next({ order: [...q.order, [f, dir === "desc" ? "desc" : "asc"]] }),
      limit: (n) => next({ limit: Math.max(0, n | 0) }),
      get: async () => { await ready; return colSnap(path, q); },
      onSnapshot: (cb) => listen({ kind: "col", path, q, cb }),
    };
  }
  const db = Object.freeze({ doc: docRef, collection: colRef });

  /* ---------- sample: the AI provider chosen in Settings ---------- */
  function parseJson(text) {
    const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
    try { return JSON.parse(t); } catch {}
    const starts = [t.indexOf("["), t.indexOf("{")].filter((i) => i >= 0);
    for (const s of starts.sort((a, b) => a - b)) {
      const end = t.lastIndexOf(t[s] === "[" ? "]" : "}");
      if (end > s) { try { return JSON.parse(t.slice(s, end + 1)); } catch {} }
    }
    throw err("bad_json", "The AI's reply wasn't valid JSON.");
  }
  const toMessages = (input) => (typeof input === "string" ? [{ role: "user", content: input }] : Array.isArray(input) ? input : [{ role: "user", content: String(input) }]);
  async function sample(input, opts = {}) {
    if (opts.signal && opts.signal.aborted) throw err("aborted", "Cancelled");
    const r = await call("llm:complete", { messages: toMessages(input), tier: opts.modelTier || "default" });
    if (typeof opts.onText === "function") { try { opts.onText({ text: r.text, delta: r.text }); } catch {} }
    return { text: r.text, truncated: !!r.truncated, modelApplied: r.model };
  }
  sample.json = async (input, opts = {}) => {
    const r = await call("llm:complete", { messages: toMessages(input), tier: opts.modelTier || "default", json: true });
    return parseJson(r.text);
  };
  sample.limits = async () => ({ images: false });

  /* ---------- mcp: only the Foresight Search service exists here ---------- */
  const mcp = Object.freeze({
    callTool: async (server, tool, input) => {
      if (server !== SEARCH_SERVER) throw err("server_not_connected", `${server} isn't available in the desktop app.`);
      if (tool === "status") return { payload: await call("search:status", null, "tool_error") };
      if (tool === "search") return { payload: await call("search:run", input || {}, "tool_error") };
      throw err("not_in_manifest", `Unknown tool ${tool}`);
    },
  });

  const downloads = Object.freeze({ save: ({ filename, data: d } = {}) => call("downloads:save", { filename, data: d }) });
  const user = Object.freeze({
    id: async () => "local", me: async () => ({ id: "local", name: "", guest: false }), profiles: async () => ({}), search: async () => [],
    isOwner: () => true, canEdit: () => true, can: async () => true,
  });

  window.claude = Object.freeze({
    desktop: true,
    aiName: F.aiName || "",
    openSettings: () => F.invoke("app:open-settings"),
    use: async (name) => {
      switch (name) {
        case "db": return db;
        case "user": return user;
        case "downloads": return downloads;
        case "mcp": return mcp;
        case "sample": return F.aiName ? sample : null; // no AI key yet: the console hides AI steps
        default: return null;
      }
    },
  });
})();
