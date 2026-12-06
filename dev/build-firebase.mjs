// Bundle the Firebase modular SDK (version pinned in package.json) into ../vendor/firebase.js.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync(new URL('./node_modules/firebase/package.json', import.meta.url)));
await build({
  entryPoints: [new URL('./firebase-entry.js', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')],
  bundle: true, format: 'esm', minify: true, target: 'es2020', platform: 'browser', legalComments: 'eof',
  outfile: new URL('../vendor/firebase.js', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
  banner: { js: `/* Firebase JS SDK ${version} (Apache-2.0), bundled by dev/build-firebase.mjs. Do not edit. */` },
});
console.log('Built vendor/firebase.js from firebase', version);
