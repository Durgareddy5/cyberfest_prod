// Local static server that applies vercel.json headers (incl. CSP) and cleanUrls.
// Run: node tools/serve.mjs [port] [--emulators] [--registration] [--concepts]
// --emulators lets the portal reach the local Auth (9099) and Firestore (8180) emulators by widening connect-src locally.
import { createServer } from "node:http";
import { readFileSync, readFile, existsSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = +process.argv[2] || 5174;
const registration = process.argv.includes('--registration');
const concepts = process.argv.includes('--concepts');
const emulators = process.argv.includes('--emulators');
const EMULATOR_ORIGINS = 'http://127.0.0.1:9099 http://127.0.0.1:8180';
const setHeader = (res, key, value) => res.setHeader(key, emulators && key === 'Content-Security-Policy' ? value.replace('connect-src ', `connect-src ${EMULATOR_ORIGINS} `).replace(' upgrade-insecure-requests', '') : value);
const cfg = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".webp": "image/webp", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json" };
const match = (src) => new RegExp("^" + src.replace(/\(\.\*\)/g, "(.*)") + "$");

// Dev-only: /?reduce=1 makes matchMedia report prefers-reduced-motion so the static
// fallback can be inspected in browsers that cannot emulate it.
const REDUCE_SHIM = `(()=>{const m=window.matchMedia.bind(window);window.matchMedia=q=>/prefers-reduced-motion:\\s*reduce/.test(q)?{matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}:m(q)})();`;

async function forwardRegistration(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, error) => { res.statusCode = status; res.end(JSON.stringify({ error })); };
  if (!registration) return fail(503, 'Registration is unavailable in this preview.');
  const operation = new URL(req.url, 'http://localhost').searchParams.get('operation');
  if (!['config', 'create', 'payment', 'status'].includes(operation)) return fail(404, 'Unknown registration operation.');
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 20_000) { req.resume(); return fail(413, 'Registration details are too large.'); }
      chunks.push(chunk);
    }
    const headers = {};
    for (const name of ['content-type', 'x-registration-key']) {
      if (req.headers[name]) headers[name] = req.headers[name];
    }
    const upstream = await fetch('http://127.0.0.1:5501/demo-cyberfest-2027/asia-south1/registration?operation=' + operation, {
      method: req.method, headers, body: size ? Buffer.concat(chunks) : undefined, signal: AbortSignal.timeout(12_000),
    });
    res.statusCode = upstream.status;
    res.end(await upstream.text());
  } catch {
    fail(502, 'Registration is temporarily unavailable. Try again in a moment.');
  }
}

createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400); return res.end(); }
  if (p === '/api/registration') return void forwardRegistration(req, res);
  if (p === "/__reduce.js") { res.setHeader("Content-Type", "text/javascript"); return res.end(REDUCE_SHIM); }
  if ((p === "/" || p === "/index.html") && /[?&]reduce=1/.test(req.url)) {
    for (const h of cfg.headers || []) if (match(h.source).test(p)) for (const kv of h.headers) setHeader(res, kv.key, kv.value);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(readFileSync(join(root, "index.html"), "utf8").replace("<head>", '<head><script src="/__reduce.js"></script>'));
  }
  for (const h of cfg.headers || []) if (match(h.source).test(p)) for (const kv of h.headers) setHeader(res, kv.key, kv.value);
  let f = join(root, p.endsWith("/") ? p + "index.html" : p);
  // --concepts: dev-only exposure of the internal portal design preview (docs/ stays blocked otherwise).
  const concept = concepts && /^[\\/]docs[\\/]portal-concepts[\\/][\w.-]+$/.test(f.slice(root.length));
  if ((!f.startsWith(root + '\\') && !f.startsWith(root + '/')) || !concept && /[\\/]\.|[\\/](src|tools|functions|docs|dev|node_modules)([\\/]|$)|[\\/](firebase\.json|firestore\.rules|DEPLOY\.md)$|\.log$/i.test(f.slice(root.length))) { res.writeHead(404); return res.end(); }
  if (!existsSync(f) && existsSync(f + ".html")) f += ".html";
  readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("not found"); }
    res.setHeader("Content-Type", types[extname(f)] || "application/octet-stream");
    // Local only: always revalidate pages and modules so an edited registration/dashboard script is never stale.
    if (!res.hasHeader("Cache-Control")) res.setHeader("Cache-Control", "no-cache");
    res.end(buf);
  });
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}`));
