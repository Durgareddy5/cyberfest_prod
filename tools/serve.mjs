// Local static server that applies vercel.json headers (incl. CSP) and cleanUrls.
// Run: node tools/serve.mjs [port]
import { createServer } from "node:http";
import { readFileSync, readFile, existsSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = +process.argv[2] || 5174;
// Optional settings for the API (Firebase key, ADMIN_EMAILS). .env* files are never committed or deployed.
// .env.local is read first, so its values win over the same names in .env.
for (const file of ['.env.local', '.env']) {
  if (existsSync(join(root, file))) process.loadEnvFile(join(root, file));
}
const cfg = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".webp": "image/webp", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json" };
const match = (src) => new RegExp("^" + src.replace(/\(\.\*\)/g, "(.*)") + "$");

// Dev-only: /?reduce=1 makes matchMedia report prefers-reduced-motion so the static
// fallback can be inspected in browsers that cannot emulate it.
const REDUCE_SHIM = `(()=>{const m=window.matchMedia.bind(window);window.matchMedia=q=>/prefers-reduced-motion:\\s*reduce/.test(q)?{matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}:m(q)})();`;

// Runs the same handlers Vercel deploys from api/. They need the Firebase key and ADMIN_EMAILS in .env (see README).
const apis = new Set(['registration', 'team', 'me', 'admin', 'problems']);
async function serveApi(name, req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, error) => { res.statusCode = status; res.end(JSON.stringify({ error })); };
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 1_000_000) { req.resume(); return fail(413, 'Request too large.'); }
      chunks.push(chunk);
    }
    const headers = {};
    for (const header of ['content-type', 'authorization']) {
      if (req.headers[header]) headers[header] = req.headers[header];
    }
    const { handle } = await import(`../api/${name}.js`);
    const response = await handle(new Request('http://localhost' + req.url, {
      method: req.method, headers, body: size ? Buffer.concat(chunks) : undefined,
    }));
    res.statusCode = response.status;
    res.end(await response.text());
  } catch {
    fail(502, 'The API is unavailable. Run npm install and check your .env settings.');
  }
}

createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400); return res.end(); }
  const api = p.match(/^\/api\/([a-z]+)$/);
  if (api && apis.has(api[1])) return void serveApi(api[1], req, res);
  if (p === "/__reduce.js") { res.setHeader("Content-Type", "text/javascript"); return res.end(REDUCE_SHIM); }
  if ((p === "/" || p === "/index.html") && /[?&]reduce=1/.test(req.url)) {
    for (const h of cfg.headers || []) if (match(h.source).test(p)) for (const kv of h.headers) res.setHeader(kv.key, kv.value);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(readFileSync(join(root, "index.html"), "utf8").replace("<head>", '<head><script src="/__reduce.js"></script>'));
  }
  for (const h of cfg.headers || []) if (match(h.source).test(p)) for (const kv of h.headers) res.setHeader(kv.key, kv.value);
  let f = join(root, p.endsWith("/") ? p + "index.html" : p);
  if ((!f.startsWith(root + '\\') && !f.startsWith(root + '/')) || /[\\/]\.|[\\/](src|tools|api|docs|dev|__dev|node_modules)([\\/]|$)|[\\/](firebase(\.[\w-]+)?\.json|firestore\.rules|DEPLOY\.md|package(-lock)?\.json)$|\.log$/i.test(f.slice(root.length))) { res.writeHead(404); return res.end(); }
  if (!existsSync(f) && existsSync(f + ".html")) f += ".html";
  readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("not found"); }
    res.setHeader("Content-Type", types[extname(f)] || "application/octet-stream");
    res.end(buf);
  });
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
