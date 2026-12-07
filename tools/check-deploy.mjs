// Checks that the API in api/ starts the way Vercel runs it, before it is deployed.
// Run: npm run check:deploy   (GitHub also runs it on every pull request into main.)
//
// Vercel starts functions with Node's require(esm) feature switched off. A package that needs it (for example
// firebase-admin 14 -> jwks-rsa 4 -> jose 6) works on a laptop but crashes every API on the live site.
// This script installs the production packages from package-lock.json into a temporary folder, as Vercel does,
// loads each API file with that feature off, and calls it once without signing in. No keys and no network:
// a healthy API simply answers "please sign in".
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Each API with a request that needs no sign-in to answer.
const requests = { me: '/api/me', registration: '/api/registration?operation=start', team: '/api/team', admin: '/api/admin?operation=overview' };
const apis = readdirSync(join(root, 'api')).filter((file) => file.endsWith('.js') && !file.startsWith('_')).map((file) => file.slice(0, -3));

const work = mkdtempSync(join(tmpdir(), 'cyberfest-check-'));
let failed = false;
try {
  console.log('Checking the API the way Vercel runs it…');
  for (const item of ['package.json', 'package-lock.json', 'api', 'registration']) {
    if (existsSync(join(root, item))) cpSync(join(root, item), join(work, item), { recursive: true });
  }
  console.log('  Installing production packages from package-lock.json…');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  try {
    execFileSync(npm, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: work, stdio: 'pipe', shell: process.platform === 'win32' });
  } catch (error) {
    throw new Error(`npm ci failed. Is package-lock.json in step with package.json?\n    ${String(error.stderr || '').trim().split('\n').slice(0, 4).join('\n    ')}`);
  }

  for (const name of apis) {
    const path = requests[name] || `/api/${name}`;
    const probe = `
      const api = await import('./api/${name}.js');
      const handle = api.GET || api.handle;
      if (typeof handle !== 'function') throw new Error('no GET handler is exported');
      const response = await handle(new Request('https://check.local${path}'));
      const text = await response.text();
      let body;
      try { body = JSON.parse(text); } catch { throw new Error('answered ' + response.status + ' without JSON: ' + text.slice(0, 120)); }
      if (response.status >= 500) throw new Error('answered ' + response.status + ': ' + (body.error || text.slice(0, 120)));
      console.log(response.status + ' ' + (body.error || 'ok'));
    `;
    // A clean environment: no Firebase keys, so nothing reaches the live project.
    const result = spawnSync(process.execPath, ['--no-experimental-require-module', '--input-type=module', '-e', probe], {
      cwd: work, encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, NODE_ENV: 'production' },
    });
    if (result.status === 0) {
      console.log(`  ✓ api/${name}.js loads and answers (${result.stdout.trim()})`);
    } else {
      failed = true;
      // The first error line is enough; temporary paths are shortened to node_modules/….
      const lines = `${result.stderr || ''}${result.stdout || ''}`.split('\n').map((line) => line.replace(/\S*?(node_modules\/)/g, '$1').trim());
      const detail = lines.find((line) => /^(\w*Error\b|Error \[)/.test(line)) || lines.find(Boolean);
      console.log(`  ✗ api/${name}.js crashed:\n    ${detail || 'exited with code ' + result.status}`);
    }
  }
} catch (error) {
  failed = true;
  console.log(`  ✗ The check could not run: ${error.message}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failed) {
  console.log('\nDo not deploy: Vercel would crash on this. If you just added or upgraded a package, undo that change.');
  process.exit(1);
}
console.log('\nSafe to deploy.');
