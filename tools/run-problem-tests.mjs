// Runs tools/test-problems.mjs inside its own, isolated emulators (firebase.ps-test.json, project demo-cyberfest-ps-test).
// Run: node tools/run-problem-tests.mjs
// On Windows, `firebase emulators:exec` can leave the Firestore emulator's Java process running after it exits.
// Before and after the run this stops only Java processes started for demo-cyberfest-ps-test, never other emulators.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const project = 'demo-cyberfest-ps-test';

function stopLeftovers() {
  if (process.platform === 'win32') {
    const script = `Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like '*--project_id ${project} *' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'inherit' });
  } else {
    spawnSync('pkill', ['-f', '--', `--project_id ${project} `], { stdio: 'ignore' });
  }
}

stopLeftovers();
const command = `npx --yes firebase-tools@13.35.1 emulators:exec --config firebase.ps-test.json --project ${project} --only firestore,auth "node tools/test-problems.mjs"`;
const result = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true });
stopLeftovers();
process.exit(result.status ?? 1);
