// Search engines behind the Foresight Search connector.
// Each engine takes {query, lang, country, count, freshness} and returns {results, note}.
// Results are normalized to {title, url, snippet, date, source, lang, country}.

const UA = "ForesightSearch/1.0 (+horizon scanning)";
// Keys come from env by default; the desktop app swaps in its encrypted settings.
let keyOf = (name) => process.env[name];
function setKeySource(fn) { keyOf = fn; }
const TIMEOUT_MS = 15000;

const clip = (s, n) => { s = String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };

async function getJson(url, headers = {}, retried = false) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await r.text();
  if (r.status === 429 && !retried) { await new Promise((ok) => setTimeout(ok, 3000)); return getJson(url, headers, true); } // one polite retry
  if (!r.ok) { const e = new Error(`HTTP ${r.status}: ${clip(text, 200)}`); e.status = r.status; throw e; }
  try { return JSON.parse(text); } catch { const e = new Error(clip(text, 200) || "Response was not JSON"); e.status = 502; throw e; }
}
async function getText(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await r.text();
  if (!r.ok) { const e = new Error(`HTTP ${r.status}: ${clip(text, 200)}`); e.status = r.status; throw e; }
  return text;
}

/* ---------- Brave Search (web + news), needs BRAVE_API_KEY ---------- */
const BRAVE_LANG = { zh: "zh-hans", pt: "pt-br", ja: "jp" };
const BRAVE_LANGS = new Set("ar eu bn bg ca zh-hans zh-hant hr cs da nl en en-gb et fi fr gl de gu he hi hu is it jp kn ko lv lt ms ml mr nb pl pt-br pt-pt pa ro ru sr sk sl es sv ta te th tr uk vi".split(" "));
function braveParams({ query, lang, country, count, freshness }, max) {
  const p = new URLSearchParams({ q: clip(query, 400), count: String(Math.min(count || 20, max)) });
  const bl = lang ? (BRAVE_LANG[lang] || lang) : "";
  if (bl && BRAVE_LANGS.has(bl)) p.set("search_lang", bl);
  if (country && /^[A-Za-z]{2}$/.test(country)) p.set("country", country.toUpperCase());
  if (freshness && /^(pd|pw|pm|py)$/.test(freshness)) p.set("freshness", freshness);
  return p;
}
async function brave(kind, args) {
  const key = keyOf("BRAVE_API_KEY");
  if (!key) return { results: [], note: "Web and news search are not set up yet: add a Brave Search API key." };
  const path = kind === "news" ? "news/search" : "web/search";
  const max = kind === "news" ? 50 : 20;
  const call = (p) => getJson(`https://api.search.brave.com/res/v1/${path}?${p}`, { "X-Subscription-Token": key });
  let data, note = "";
  try { data = await call(braveParams(args, max)); }
  catch (e) {
    if (e.status !== 422) throw e;
    // unsupported country/language combination: retry without them
    data = await call(braveParams({ ...args, lang: "", country: "" }, max)); note = "Language or country filter not supported for this search, so it ran without them.";
  }
  const list = kind === "news" ? (data.results || []) : ((data.web && data.web.results) || []);
  return {
    note,
    results: list.map((x) => ({
      title: clip(x.title, 300), url: safeUrl(x.url), snippet: clip([x.description, ...(x.extra_snippets || []).slice(0, 1)].join(" "), 500),
      date: x.page_age || x.age || "", source: (x.meta_url && x.meta_url.hostname) || (x.profile && x.profile.name) || "", lang: x.language || "", country: "",
    })).filter((x) => x.url),
  };
}

/* ---------- GDELT (global news, 65 languages, free; one request per 5 s) ---------- */
let lastGdelt = 0;
async function gdelt({ query, count, timespan }) {
  const wait = lastGdelt + 5200 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGdelt = Date.now();
  const p = new URLSearchParams({ query, mode: "artlist", format: "json", maxrecords: String(Math.min(count || 50, 75)), sort: "hybridrel", timespan: timespan || "12m" });
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?${p}`;
  let text;
  try { text = await getText(url); }
  catch (e) {
    if (e.status !== 429) throw e;
    await new Promise((r) => setTimeout(r, 6000)); lastGdelt = Date.now();
    try { text = await getText(url); }
    catch (e2) { if (e2.status === 429) return { results: [], note: "GDELT is rate-limiting this server right now (one request per 5 seconds). Try again shortly." }; throw e2; }
  }
  let data; try { data = JSON.parse(text); } catch { return { results: [], note: "GDELT: " + clip(text, 240) }; }
  return {
    note: "",
    results: (data.articles || []).map((a) => ({ title: clip(a.title, 300), url: safeUrl(a.url), snippet: "", date: a.seendate || "", source: a.domain || "", lang: a.language || "", country: a.sourcecountry || "" })).filter((x) => x.url),
  };
}

/* ---------- OpenAlex (scholarly works, free) ---------- */
function abstractOf(inv) {
  if (!inv) return "";
  const words = []; for (const [w, pos] of Object.entries(inv)) for (const i of pos) words[i] = w;
  return words.filter(Boolean).slice(0, 60).join(" ");
}
async function openalex({ query, count }) {
  const since = new Date(Date.now() - 5 * 365 * 864e5).toISOString().slice(0, 10);
  const p = new URLSearchParams({ search: query, "per-page": String(Math.min(count || 20, 50)), filter: `from_publication_date:${since}`, select: "id,doi,title,publication_date,primary_location,abstract_inverted_index,authorships,language" });
  if (keyOf("OPENALEX_API_KEY")) p.set("api_key", keyOf("OPENALEX_API_KEY"));
  const data = await getJson(`https://api.openalex.org/works?${p}`);
  return {
    note: "",
    results: (data.results || []).map((w) => {
      const loc = w.primary_location || {}; const inst = (w.authorships || []).flatMap((a) => a.institutions || []);
      return { title: clip(w.title, 300), url: safeUrl(w.doi || loc.landing_page_url || w.id), snippet: clip(abstractOf(w.abstract_inverted_index), 500), date: w.publication_date || "",
        source: (loc.source && loc.source.display_name) || "", lang: w.language || "", country: (inst.find((i) => i.country_code) || {}).country_code || "" };
    }).filter((x) => x.url),
  };
}

/* ---------- arXiv (preprints, free) ---------- */
async function arxiv({ query, count }) {
  const words = String(query).replace(/[()"]/g, " ").split(/\s+/).filter((w) => w && !/^(OR|AND|NOT)$/.test(w)).slice(0, 6);
  const sq = words.map((w) => `all:${w}`).join(" AND ");
  const p = new URLSearchParams({ search_query: sq, max_results: String(Math.min(count || 20, 50)), sortBy: "relevance" });
  const xml = await getText(`https://export.arxiv.org/api/query?${p}`);
  const tag = (e, t) => { const m = e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? m[1] : ""; };
  return {
    note: "",
    results: [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({ title: clip(tag(m[1], "title"), 300), url: safeUrl(tag(m[1], "id").trim()), snippet: clip(tag(m[1], "summary"), 500), date: tag(m[1], "published").slice(0, 10), source: "arXiv", lang: "en", country: "" })).filter((x) => x.url),
  };
}

/* ---------- Federal Register (US rules, notices, executive documents, free) ---------- */
async function federalRegister({ query, count }) {
  const p = new URLSearchParams({ "conditions[term]": query, per_page: String(Math.min(count || 20, 50)), order: "relevance" });
  const data = await getJson(`https://www.federalregister.gov/api/v1/documents.json?${p}`);
  return {
    note: "",
    results: (data.results || []).map((d) => ({ title: clip(d.title, 300), url: safeUrl(d.html_url), snippet: clip(`${d.type || ""}${d.agencies && d.agencies.length ? " · " + d.agencies.map((a) => a.name).filter(Boolean).join(", ") : ""}. ${d.abstract || ""}`, 500), date: d.publication_date || "", source: "Federal Register", lang: "en", country: "US" })).filter((x) => x.url),
  };
}

/* ---------- Hacker News via Algolia (free) ---------- */
async function hackerNews({ query, count }) {
  const p = new URLSearchParams({ query: String(query).replace(/["()]/g, " ").replace(/\bOR\b/g, " "), tags: "story", hitsPerPage: String(Math.min(count || 20, 50)), numericFilters: `created_at_i>${Math.floor(Date.now() / 1000) - 2 * 365 * 86400}` });
  const data = await getJson(`https://hn.algolia.com/api/v1/search?${p}`);
  return {
    note: "",
    results: (data.hits || []).map((h) => ({ title: clip(h.title, 300), url: safeUrl(h.url || `https://news.ycombinator.com/item?id=${h.objectID}`), snippet: `${h.points || 0} points, ${h.num_comments || 0} comments on Hacker News`, date: (h.created_at || "").slice(0, 10), source: "Hacker News", lang: "en", country: "" })).filter((x) => x.url),
  };
}

/* ---------- GitHub repositories (free; GITHUB_TOKEN raises the limit) ---------- */
async function github({ query, count }) {
  const q = String(query).replace(/["()]/g, " ").replace(/\bOR\b/g, " ").replace(/\s+/g, " ").trim();
  const p = new URLSearchParams({ q, per_page: String(Math.min(count || 20, 50)), sort: "updated" });
  const headers = { Accept: "application/vnd.github+json" };
  if (keyOf("GITHUB_TOKEN")) headers.Authorization = `Bearer ${keyOf("GITHUB_TOKEN")}`;
  const data = await getJson(`https://api.github.com/search/repositories?${p}`, headers);
  return {
    note: "",
    results: (data.items || []).map((r) => ({ title: clip(r.full_name, 300), url: safeUrl(r.html_url), snippet: clip(`${r.description || ""} (${r.stargazers_count || 0} stars)`, 500), date: (r.updated_at || "").slice(0, 10), source: "GitHub", lang: "", country: "" })).filter((x) => x.url),
  };
}

const ENGINES = {
  web: { run: (a) => brave("web", a), needs: "BRAVE_API_KEY", about: "General web search (Brave). Supports site:domain, quotes and OR." },
  news: { run: (a) => brave("news", a), needs: "BRAVE_API_KEY", about: "News search (Brave)." },
  gdelt: { run: gdelt, about: "GDELT global news index in 65 languages. Supports sourcelang:, sourcecountry:, quotes and (A OR B)." },
  openalex: { run: openalex, about: "OpenAlex scholarly works from the last 5 years." },
  arxiv: { run: arxiv, about: "arXiv preprints." },
  federal_register: { run: federalRegister, about: "US Federal Register documents." },
  hacker_news: { run: hackerNews, about: "Hacker News stories from the last 2 years." },
  github: { run: github, about: "GitHub repositories." },
};

async function runSearch(args) {
  const engine = ENGINES[args.engine];
  if (!engine) throw Object.assign(new Error(`Unknown engine "${args.engine}". Use one of: ${Object.keys(ENGINES).join(", ")}`), { user: true });
  const query = String(args.query || "").trim();
  if (!query) throw Object.assign(new Error("query is required"), { user: true });
  const out = await engine.run({ ...args, query });
  return { engine: args.engine, query, count: out.results.length, note: out.note || "", results: out.results };
}

function status() {
  return { engines: Object.entries(ENGINES).map(([id, e]) => ({ engine: id, ready: !e.needs || !!keyOf(e.needs), about: e.about, ...(e.needs && !keyOf(e.needs) ? { missing: e.needs } : {}) })) };
}

module.exports = { ENGINES, runSearch, status, setKeySource };
