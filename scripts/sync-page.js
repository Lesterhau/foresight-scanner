// Builds app/console.html from the console page (page/signal-desk.html, the same file published as the Claude artifact).
// Wraps it in a full document, loads shim.js first, and adds a Content Security Policy that blocks the page
// from contacting anything itself (all network use goes through the app, which holds the keys).
// Usage: node scripts/sync-page.js [path/to/signal-desk.html] [--bump]
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith("--")) || path.join(root, "page", "signal-desk.html");
const body = fs.readFileSync(src, "utf8");
if (!/Foresight Scanning Console/.test(body)) { console.error("That doesn't look like the console page."); process.exit(1); }

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
].join("; ");
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<script src="shim.js"></script>
</head>
<body>
${body.replace(/^﻿/, "")}
</body>
</html>
`;
fs.writeFileSync(path.join(root, "app", "console.html"), html);
if (path.resolve(src) !== path.resolve(root, "page", "signal-desk.html")) fs.copyFileSync(src, path.join(root, "page", "signal-desk.html"));

const vFile = path.join(root, "app", "page-version.json");
const v = fs.existsSync(vFile) ? JSON.parse(fs.readFileSync(vFile, "utf8")) : { version: 0 };
if (args.includes("--bump") || !v.version) { v.version = (v.version || 0) + 1; fs.writeFileSync(vFile, JSON.stringify(v, null, 2) + "\n"); }
console.log(`app/console.html written (console version ${v.version}).`);
