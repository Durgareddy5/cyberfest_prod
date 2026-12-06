// Local static server that applies vercel.json headers (incl. CSP) and cleanUrls.
// Run: node tools/serve.mjs [port] [--registration]
import { createServer } from "node:http";
import { readFileSync, readFile, existsSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = +process.argv[2] || 5174;
const registration = process.argv.includes('--registration');
// Local registration tests always use the Firestore emulator, never the live database.
if (registration) {
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8180';
  process.env.GCLOUD_PROJECT = 'demo-cyberfest-2027';
} else {
  // Optional, for testing login against the live Firebase project. .env* files are never committed or deployed.
  // .env.local is read first, so its values win over the same names in .env.
  for (const file of ['.env.local', '.env']) {
    if (existsSync(join(root, file))) process.loadEnvFile(join(root, file));
  }
}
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
    // Run the same handler Vercel deploys from api/registration.js, against the local Firestore emulator.
    const { handle } = await import('../api/registration.js');
    const response = await handle(new Request('http://localhost' + req.url, {
      method: req.method, headers, body: size ? Buffer.concat(chunks) : undefined,
    }));
    res.statusCode = response.status;
    res.end(await response.text());
  } catch {
    fail(502, 'Registration is unavailable. Run npm install, and check that the Firestore emulator is running.');
  }
}

// Runs api/me.js, the same handler Vercel deploys. Needs FIREBASE_SERVICE_ACCOUNT(_FILE) and ADMIN_EMAILS in .env.local.
async function serveMe(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { handle } = await import('../api/me.js');
    const headers = req.headers.authorization ? { authorization: req.headers.authorization } : {};
    const response = await handle(new Request('http://localhost' + req.url, { method: req.method, headers }));
    res.statusCode = response.status;
    res.end(await response.text());
  } catch {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: 'The login service is unavailable. Run npm install and check .env.local.' }));
  }
}

createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400); return res.end(); }
  if (p === '/api/registration') return void forwardRegistration(req, res);
  if (p === '/api/me') return void serveMe(req, res);
  if (p === "/__reduce.js") { res.setHeader("Content-Type", "text/javascript"); return res.end(REDUCE_SHIM); }
  if ((p === "/" || p === "/index.html") && /[?&]reduce=1/.test(req.url)) {
    for (const h of cfg.headers || []) if (match(h.source).test(p)) for (const kv of h.headers) res.setHeader(kv.key, kv.value);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(readFileSync(join(root, "index.html"), "utf8").replace("<head>", '<head><script src="/__reduce.js"></script>'));
  }
  for (const h of cfg.headers || []) if (match(h.source).test(p)) for (const kv of h.headers) res.setHeader(kv.key, kv.value);
  let f = join(root, p.endsWith("/") ? p + "index.html" : p);
  if ((!f.startsWith(root + '\\') && !f.startsWith(root + '/')) || /[\\/]\.|[\\/](src|tools|api|docs|node_modules)([\\/]|$)|[\\/](firebase\.json|firestore\.rules|DEPLOY\.md|package(-lock)?\.json)$|\.log$/i.test(f.slice(root.length))) { res.writeHead(404); return res.end(); }
  if (!existsSync(f) && existsSync(f + ".html")) f += ".html";
  readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("not found"); }
    res.setHeader("Content-Type", types[extname(f)] || "application/octet-stream");
    res.end(buf);
  });
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
