// End-to-end tests of the Hackathon themes and problem statements (api/_problems.js, /api/problems, /api/admin ps*).
// Runs only against its own emulators: project demo-cyberfest-ps-test on Firestore 127.0.0.1:8280 and Auth 127.0.0.1:9299
// (firebase.ps-test.json). It clears that project only, never another emulator project.
//   node tools/run-problem-tests.mjs    starts those emulators, runs this file, stops them
//   node tools/test-problems.mjs        when they already run (npx --yes firebase-tools@13.35.1 emulators:start --config firebase.ps-test.json --project demo-cyberfest-ps-test --only firestore,auth in another terminal)
// All data below is made up.
import assert from 'node:assert/strict';

const PROJECT = 'demo-cyberfest-ps-test';
const FIRESTORE = '127.0.0.1:8280';
const AUTH = '127.0.0.1:9299';
Object.assign(process.env, {
  FIRESTORE_EMULATOR_HOST: FIRESTORE, FIREBASE_AUTH_EMULATOR_HOST: AUTH, GCLOUD_PROJECT: PROJECT, ADMIN_EMAILS: 'organiser@example.com',
});
for (const name of ['FIREBASE_SERVICE_ACCOUNT', 'FIREBASE_SERVICE_ACCOUNT_FILE', 'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) delete process.env[name];

const { auth, database } = await import('../api/_firebase.js');
const problems = (await import('../api/problems.js')).handle;
const admin = (await import('../api/admin.js')).handle;
const team = (await import('../api/team.js')).handle;
const { memberRef, registrationRef } = await import('../api/_team.js');
const { allocationRef, themeRef } = await import('../api/_problems.js');
const { csvCell, csvText } = await import('../organiser/csv.js');
const db = database();

const wipe = async () => {
  await fetch(`http://${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
};
await wipe();

const tokens = new Map();
async function token(name) {
  if (tokens.has(name)) return tokens.get(name);
  const email = `${name}@example.com`;
  const user = await auth().createUser({ email, emailVerified: true, displayName: name });
  const custom = await auth().createCustomToken(user.uid);
  const response = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=test`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const entry = { idToken: (await response.json()).idToken, uid: user.uid, email };
  tokens.set(name, entry);
  return entry;
}

async function call(handler, method, path, who, body) {
  const headers = {};
  if (who) headers.authorization = 'Bearer ' + (await token(who)).idToken;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await handler(new Request('http://localhost' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text), text };
}
const view = (who) => call(problems, 'GET', '/api/problems', who);
const choose = (who, body) => call(problems, 'POST', '/api/problems?operation=choose', who, body);
const ops = (operation, body, who = 'organiser') => call(admin, body === undefined ? 'GET' : 'POST', `/api/admin?operation=${operation}`, who, body);
const overview = async () => (await ops('psOverview')).body;
const themeOf = async (id) => (await overview()).themes.find((t) => t.id === id);

// A registered team written straight into Firestore, the way /api/registration stores a paid team.
async function seedTeam(leader, others, { track = 'hackathon', status = 'confirmed', teamName } = {}) {
  const names = [leader, ...others];
  const emails = [];
  for (const name of names) emails.push((await token(name)).email);
  const id = (await token(leader)).uid;
  await registrationRef(db, id).set({
    track, teamName: teamName || `${leader} team`, teamSize: names.length, memberEmails: emails, leaderUid: id, status,
    reference: `CF27-${id.slice(0, 16).toUpperCase()}`, amount: names.length * 500,
    members: emails.map((email, i) => ({ name: names[i], email, phone: '9876543210', institution: 'Test College', year: '3', degree: 'B.Tech', degreeOther: '', department: 'CSE' })),
  });
  for (const email of emails) await memberRef(db, email).set({ status: 'registered', owner: id, registrationId: id, track });
  return id;
}

let passed = 0;
async function check(title, work) {
  await work();
  passed++;
  console.log('  ✓', title);
}
const ok = (r, status = 200) => assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 800));

// Made-up content. Draft-only markers must never reach a team.
const statement = (id, title, extra = {}) => ({
  id, title, description: `Build a working prototype for ${title}. Plain text only.`, requirements: 'Working demo\nShort report', deliverables: 'Source code\nSlides', order: 0, ...extra,
});
const SECRET = 'UNRELEASED-MARKER-7Q';

const ids = {};
async function createTheme(name, capacity, order = 0) {
  const r = await ops('psThemeCreate', { name, description: `${name} theme (test).`, order, capacity });
  ok(r, 201);
  return r.body.theme;
}
async function addStatement(theme, ps) {
  const r = await ops('psStatementSave', { id: theme.id, version: theme.version, originalId: null, statement: ps });
  ok(r);
  return r.body.theme;
}
async function act(operation, id, extra = {}) {
  const theme = await themeOf(id);
  const r = await ops(operation, { id, version: theme.version, ...extra });
  return r;
}
async function openTheme(id, { allowChanges = true } = {}) {
  ok(await act('psPublish', id));
  ok(await act('psRelease', id, { released: true }));
  ok(await act('psSelection', id, { selectionOpen: true, allowChanges }));
}
const themeFor = async (who, id) => (await view(who)).body.themes.find((t) => t.id === id);
async function pick(who, themeId, psId, current) {
  const theme = await themeFor(who, themeId);
  const saved = (await view(who)).body.selection;
  return choose(who, { themeId, psId, revision: theme?.revision ?? 1, current: current !== undefined ? current : saved?.psId ? { themeId: saved.themeId, psId: saved.psId } : null });
}
const allocation = async (teamId) => (await allocationRef(db, teamId).get()).data();
const occupancy = async (id) => {
  const t = (await themeRef(db, id).get()).data();
  return { occupied: t.occupied, counts: t.counts };
};

// ---- Teams ----------------------------------------------------------------------------------------------
const T1 = await seedTeam('lead1', ['mate1a', 'mate1b']);
const T2 = await seedTeam('lead2', ['mate2a', 'mate2b']);
const T3 = await seedTeam('lead3', ['mate3a', 'mate3b']);
const T4 = await seedTeam('lead4', ['mate4a', 'mate4b']);
const T5 = await seedTeam('lead5', ['mate5a', 'mate5b']);
await seedTeam('pendlead', ['pendmate1', 'pendmate2'], { status: 'pending_verification' });
await seedTeam('rejlead', ['rejmate1', 'rejmate2'], { status: 'rejected' });
await seedTeam('ctflead', ['ctfmate'], { track: 'ctf' });

console.log('Access');

await check('signed-out requests are refused', async () => {
  assert.equal((await call(problems, 'GET', '/api/problems')).status, 401);
  assert.equal((await call(problems, 'POST', '/api/problems?operation=choose', null, {})).status, 401);
  assert.equal((await call(admin, 'GET', '/api/admin?operation=psOverview')).status, 401);
});

await check('only organisers can use the problem statement admin operations, including the preview data', async () => {
  for (const who of ['lead1', 'mate1a', 'stranger']) {
    assert.equal((await ops('psOverview', undefined, who)).status, 403);
    assert.equal((await ops('psThemeCreate', { name: 'Hijack', capacity: 5 }, who)).status, 403);
  }
});

await check('organisers create themes with a team capacity and add draft problem statements', async () => {
  let a = await createTheme('Applied Security', 2, 1);
  a = await addStatement(a, statement('AS-01', 'Phishing triage'));
  a = await addStatement(a, statement('AS-02', 'Log anomaly finder', { order: 2 }));
  ids.A = a.id;
  let b = await createTheme('Blue Team Tools', 1, 2);
  b = await addStatement(b, statement('BT-01', 'Incident timeline'));
  ids.B = b.id;
  let c = await createTheme(`Hidden ${SECRET}`, 3, 3);
  c = await addStatement(c, statement('HD-01', `Secret ${SECRET}`, { description: `Never shown ${SECRET}` }));
  ids.C = c.id;
  let e = await createTheme('Edge Cases', 1, 4);
  e = await addStatement(e, statement('EC-01', 'Final slot'));
  ids.E = e.id;
  assert.equal(a.draft.statements.length, 2);
  assert.equal(a.changed, true);
  assert.equal(a.published, null);
});

await check('invalid theme and PS input is refused field by field', async () => {
  const r = await ops('psThemeCreate', { name: 'x', capacity: -1, order: 'a' });
  assert.equal(r.status, 400);
  assert.ok(r.body.fields.name && r.body.fields.capacity && r.body.fields.order);
  const a = await themeOf(ids.A);
  const bad = await ops('psStatementSave', { id: ids.A, version: a.version, originalId: null, statement: { id: 'bad id!', title: '', description: 'short' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.id && bad.body.fields.title && bad.body.fields.description);
  const dup = await ops('psStatementSave', { id: ids.B, version: (await themeOf(ids.B)).version, originalId: null, statement: statement('as-01', 'Duplicate across themes') });
  assert.equal(dup.status, 409, 'PS IDs are unique across all themes (case-insensitive)');
});

await check('forty short problem statements can be saved and published in one theme', async () => {
  let t = await createTheme('Forty brief statements', 5);
  for (let i = 0; i < 40; i++) t = await addStatement(t, statement(`SHORT-${i}`, `Brief statement ${i}`));
  const result = await ops('psPublish', { id: t.id, version: t.version });
  ok(result);
  assert.equal(result.body.theme.published.statements.length, 40);
  ok(await act('psThemeDelete', t.id));
});

await check('large drafts are refused before saving and the last accepted version still publishes', async () => {
  let t = await createTheme('Large ASCII statements', 5);
  let refused = false;
  for (let i = 0; i < 40; i++) {
    const result = await ops('psStatementSave', { id: t.id, version: t.version, statement: statement(`LARGE-${i}`, `Large statement ${i}`, {
      description: 'D'.repeat(6000), requirements: 'R'.repeat(4000), deliverables: 'L'.repeat(4000),
    }) });
    if (result.status === 400) {
      assert.match(result.body.error, /400 KiB/);
      refused = true;
      break;
    }
    ok(result);
    t = result.body.theme;
  }
  assert.equal(refused, true, 'an unpublishable draft must not be accepted');
  const unchanged = await themeOf(t.id);
  assert.equal(unchanged.version, t.version);
  assert.equal(unchanged.draft.statements.length, t.draft.statements.length);
  ok(await ops('psPublish', { id: t.id, version: t.version }));
  ok(await act('psThemeDelete', t.id));
});

await check('content limits count UTF-8 bytes rather than characters', async () => {
  let t = await createTheme('Unicode content boundary', 5);
  for (let i = 0; i < 9; i++) t = await addStatement(t, statement(`UTF8-${i}`, `Unicode statement ${i}`, {
    description: '\u4e2d'.repeat(6000), requirements: '\u4e2d'.repeat(4000), deliverables: '\u4e2d'.repeat(4000),
  }));
  const rejected = await ops('psStatementSave', { id: t.id, version: t.version, statement: statement('UTF8-10', 'Byte limit reached', {
    description: '\u4e2d'.repeat(6000), requirements: '\u4e2d'.repeat(4000), deliverables: '\u4e2d'.repeat(4000),
  }) });
  ok(rejected, 400);
  assert.match(rejected.body.error, /400 KiB/);
  ok(await ops('psPublish', { id: t.id, version: t.version }));
  ok(await act('psThemeDelete', t.id));
});

await check('an older oversized draft cannot publish but can be reduced without losing it', async () => {
  let t = await createTheme('Existing oversized draft', 5);
  const statements = Array.from({ length: 40 }, (_, i) => statement(`LEGACY-${i}`, `Legacy statement ${i}`, {
    description: 'D'.repeat(6000), requirements: 'R'.repeat(4000), deliverables: 'L'.repeat(4000),
  }));
  await themeRef(db, t.id).update({ draft: { ...t.draft, statements } });
  const rejected = await ops('psPublish', { id: t.id, version: t.version });
  ok(rejected, 400);
  assert.match(rejected.body.error, /400 KiB/);
  for (let i = 39; i >= 28; i--) {
    const result = await ops('psStatementDelete', { id: t.id, version: t.version, psId: `LEGACY-${i}` });
    ok(result);
    t = result.body.theme;
  }
  ok(await ops('psPublish', { id: t.id, version: t.version }));
  ok(await act('psThemeDelete', t.id));
});

await check('unconfirmed, rejected, CTF and unregistered people get no problem statement content', async () => {
  for (const [who, state] of [['pendlead', 'not-confirmed'], ['pendmate1', 'not-confirmed'], ['rejlead', 'not-confirmed'], ['ctflead', 'not-eligible'], ['ctfmate', 'not-eligible'], ['stranger', 'not-eligible']]) {
    const r = await view(who);
    assert.equal(r.status, 403, who);
    assert.equal(r.body.state, state, who);
    assert.equal(r.body.themes, undefined, who);
    const c = await choose(who, { themeId: ids.A, psId: 'AS-01', revision: 1, current: null });
    assert.equal(c.status, 403, `${who} cannot choose`);
  }
});

console.log('Draft, publish and release');

await check('nothing is visible before release, even to confirmed Hackathon teams', async () => {
  const r = await view('mate1a');
  ok(r);
  assert.deepEqual(r.body.themes, []);
  assert.equal(r.body.selection, null);
  assert.equal(r.body.leader, false);
  assert.equal((await view('lead1')).body.leader, true);
});

await check('releasing needs a published version; publishing needs at least one PS', async () => {
  assert.equal((await act('psRelease', ids.A, { released: true })).status, 409);
  const empty = await createTheme('Empty theme', 1);
  assert.equal((await act('psPublish', empty.id)).status, 409);
  ok(await act('psThemeDelete', empty.id));
});

await check('published-but-unreleased and draft-only themes stay hidden; released ones show published content only', async () => {
  ok(await act('psPublish', ids.A));
  ok(await act('psRelease', ids.A, { released: true }));
  ok(await act('psPublish', ids.B));
  ok(await act('psPublish', ids.C));
  const r = await view('lead1');
  assert.deepEqual(r.body.themes.map((t) => t.id), [ids.A]);
  const a = r.body.themes[0];
  assert.equal(a.capacity, 2);
  assert.equal(a.remaining, 2);
  assert.equal(a.selectionOpen, false);
  assert.deepEqual(a.statements.map((s) => s.id), ['AS-01', 'AS-02']);
  for (const hidden of [SECRET, 'Blue Team', 'BT-01', 'draft', 'counts', 'occupied', 'version', 'publishedBy']) assert.ok(!r.text.includes(hidden), `response leaks ${hidden}`);
});

await check('guessed or unreleased theme and PS IDs answer exactly like unknown ones', async () => {
  const probes = [[ids.C, 'HD-01'], [ids.B, 'BT-01'], ['no-such-theme', 'AS-01'], [ids.A, 'NO-SUCH'], [ids.A, 'HD-01'], ['../psThemes', 'X'], [ids.A, '<b>']];
  const answers = [];
  for (const [themeId, psId] of probes) {
    const r = await choose('lead1', { themeId, psId, revision: 1, current: null });
    assert.equal(r.status, 404, `${themeId}/${psId}`);
    assert.ok(!r.text.includes(SECRET) && !r.text.includes('Blue Team') && !r.text.includes('Incident'));
    answers.push(r.text);
  }
  assert.equal(new Set(answers).size, 1, 'every probe gets the same answer');
  assert.equal(await allocation(T1), undefined);
});

await check('direct Firestore access from a browser is denied by the rules', async () => {
  for (const path of [`psThemes/${ids.C}`, `psAllocations/${T1}`, 'psActivity']) {
    const r = await fetch(`http://${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`);
    assert.equal(r.status, 403, path);
  }
  const userToken = (await token('lead1')).idToken;
  const r = await fetch(`http://${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/psThemes/${ids.C}`, { headers: { authorization: `Bearer ${userToken}` } });
  assert.equal(r.status, 403, 'even for a signed-in user');
});

console.log('Choosing');

await check('while selection is closed nobody can choose, but released content stays readable', async () => {
  const r = await pick('lead1', ids.A, 'AS-01');
  assert.equal(r.status, 409);
  assert.equal(r.body.state, 'closed');
  assert.equal((await view('mate1a')).body.themes.length, 1);
});

await check('only the team leader can choose; teammates are refused', async () => {
  ok(await act('psSelection', ids.A, { selectionOpen: true, allowChanges: true }));
  const r = await pick('mate1a', ids.A, 'AS-01');
  assert.equal(r.status, 403);
  assert.equal(r.body.state, 'not-leader');
});

await check('the leader\'s choice is saved and the whole team sees it', async () => {
  const r = await pick('lead1', ids.A, 'AS-01');
  ok(r);
  assert.equal(r.body.saved, true);
  assert.equal(r.body.selection.psId, 'AS-01');
  for (const who of ['mate1a', 'mate1b']) {
    const seen = (await view(who)).body.selection;
    assert.equal(seen.themeName, 'Applied Security');
    assert.equal(seen.title, 'Phishing triage');
    assert.equal(seen.chosenBy, 'lead1@example.com');
  }
  assert.equal((await themeFor('lead2', ids.A)).remaining, 1);
});

await check('duplicate submissions and retries never take another place', async () => {
  for (let i = 0; i < 3; i++) {
    const r = await choose('lead1', { themeId: ids.A, psId: 'AS-01', revision: 1, current: null });
    ok(r);
    assert.equal(r.body.unchanged, true);
  }
  assert.deepEqual(await occupancy(ids.A), { occupied: 1, counts: { 'AS-01': 1 } });
});

await check('a request from a stale page (old current choice) is refused', async () => {
  const r = await choose('lead1', { themeId: ids.A, psId: 'AS-02', revision: 1, current: null });
  assert.equal(r.status, 409);
  assert.equal(r.body.state, 'stale');
  assert.equal((await allocation(T1)).psId, 'AS-01');
});

await check('a published revision keeps allocations; a choice made against the old revision is refused', async () => {
  let a = await themeOf(ids.A);
  const edited = await ops('psStatementSave', { id: ids.A, version: a.version, originalId: 'AS-01', statement: statement('AS-01', 'Phishing triage v2') });
  ok(edited);
  assert.equal((await themeFor('lead1', ids.A)).statements[0].title, 'Phishing triage', 'draft edits are not visible before publishing');
  ok(await act('psPublish', ids.A));
  a = await themeOf(ids.A);
  assert.equal(a.publishedRevision, 2);
  assert.equal((await view('mate1a')).body.selection.title, 'Phishing triage v2', 'the allocation survives the revision');
  const stale = await choose('lead2', { themeId: ids.A, psId: 'AS-01', revision: 1, current: null });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.state, 'stale');
  ok(await choose('lead2', { themeId: ids.A, psId: 'AS-01', revision: 2, current: null }));
});

await check('later draft edits stay hidden until published again', async () => {
  const a = await themeOf(ids.A);
  ok(await ops('psStatementSave', { id: ids.A, version: a.version, originalId: 'AS-02', statement: statement('AS-02', `Rewritten ${SECRET}`) }));
  const r = await view('lead3');
  assert.ok(!r.text.includes(SECRET));
  assert.equal((await themeOf(ids.A)).changed, true);
});

await check('capacity belongs to the theme: two teams on the SAME PS fill a 2-team theme, and every PS in it is then closed to new teams', async () => {
  assert.deepEqual(await occupancy(ids.A), { occupied: 2, counts: { 'AS-01': 2 } });
  const t = await themeFor('lead3', ids.A);
  assert.equal(t.remaining, 0);
  assert.equal(t.full, true);
  const r = await pick('lead3', ids.A, 'AS-02');
  assert.equal(r.status, 409);
  assert.equal(r.body.state, 'full');
});

await check('a team already in a full theme may still switch PS inside it; occupancy is unchanged', async () => {
  const r = await pick('lead1', ids.A, 'AS-02');
  ok(r);
  assert.deepEqual(await occupancy(ids.A), { occupied: 2, counts: { 'AS-01': 1, 'AS-02': 1 } });
});

await check('a cross-theme change takes the new place and frees the old one atomically', async () => {
  ok(await act('psRelease', ids.B, { released: true }));
  ok(await act('psSelection', ids.B, { selectionOpen: true, allowChanges: true }));
  ok(await pick('lead1', ids.B, 'BT-01'));
  assert.deepEqual(await occupancy(ids.A), { occupied: 1, counts: { 'AS-01': 1 } });
  assert.deepEqual(await occupancy(ids.B), { occupied: 1, counts: { 'BT-01': 1 } });
  assert.equal((await allocation(T1)).themeId, ids.B);
  ok(await pick('lead3', ids.A, 'AS-02')); // the freed place can be taken
});

await check('a failed cross-theme change keeps the previous allocation', async () => {
  await openTheme(ids.E);
  ok(await pick('lead4', ids.E, 'EC-01'));
  const r = await pick('lead1', ids.E, 'EC-01');
  assert.equal(r.status, 409);
  assert.equal(r.body.state, 'full');
  assert.equal((await allocation(T1)).psId, 'BT-01');
  assert.deepEqual(await occupancy(ids.B), { occupied: 1, counts: { 'BT-01': 1 } });
});

await check('two teams racing for the final place: exactly one wins', async () => {
  const a = await themeOf(ids.E);
  ok(await ops('psThemeUpdate', { id: ids.E, version: a.version, name: 'Edge Cases', description: '', order: 4, capacity: 2 }));
  const revision = (await themeFor('lead5', ids.E)).revision;
  const results = await Promise.all([
    choose('lead5', { themeId: ids.E, psId: 'EC-01', revision, current: null }),
    choose('lead2', { themeId: ids.E, psId: 'EC-01', revision, current: { themeId: ids.A, psId: 'AS-01' } }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body)));
  assert.equal((await occupancy(ids.E)).occupied, 2);
  const loser = results.find((r) => r.status === 409);
  assert.equal(loser.body.state, 'full');
  // The loser keeps what it had: no place (lead5), or its place in theme A (lead2).
  if (results[0].status === 200) {
    assert.equal((await allocation(T5)).themeId, ids.E);
    assert.equal((await allocation(T2)).psId, 'AS-01');
    assert.equal((await occupancy(ids.A)).occupied, 2);
  } else {
    assert.equal(await allocation(T5), undefined);
    assert.equal((await allocation(T2)).themeId, ids.E);
    assert.equal((await occupancy(ids.A)).occupied, 1);
  }
});

await check('many identical requests at once from one leader take one place', async () => {
  let d = await createTheme('Duplicates', 5, 5);
  d = await addStatement(d, statement('DU-01', 'Duplicate race'));
  ids.D = d.id;
  await openTheme(ids.D);
  // lead3 currently holds AS-02.
  const revision = (await themeFor('lead3', ids.D)).revision;
  const body = { themeId: ids.D, psId: 'DU-01', revision, current: { themeId: ids.A, psId: 'AS-02' } };
  const results = await Promise.all(Array.from({ length: 6 }, () => choose('lead3', body)));
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => [r.status, r.body.error])));
  assert.deepEqual(await occupancy(ids.D), { occupied: 1, counts: { 'DU-01': 1 } });
  assert.equal((await occupancy(ids.A)).counts['AS-02'], undefined);
});

console.log('Selection controls');

await check('with changes locked, a saved choice cannot be changed but a first choice still can', async () => {
  ok(await act('psSelection', ids.D, { selectionOpen: true, allowChanges: false }));
  const t6 = await seedTeam('lead6', ['mate6a', 'mate6b']);
  ok(await pick('lead6', ids.D, 'DU-01'));
  assert.equal((await allocation(t6)).psId, 'DU-01');
  const moved = await pick('lead3', ids.B, 'BT-01');
  assert.equal(moved.status, 409);
  assert.equal(moved.body.state, 'locked');
});

await check('closing selection keeps choices and content visible and refuses new choices', async () => {
  ok(await act('psSelection', ids.D, { selectionOpen: false, allowChanges: false }));
  const seen = await view('mate3b');
  assert.equal(seen.body.selection.psId, 'DU-01');
  assert.ok(seen.body.themes.some((t) => t.id === ids.D && !t.selectionOpen));
  const t7 = await seedTeam('lead7', ['mate7a', 'mate7b']);
  const r = await pick('lead7', ids.D, 'DU-01');
  assert.equal(r.status, 409);
  assert.equal(r.body.state, 'closed');
  assert.equal(await allocation(t7), undefined);
});

await check('opening selection needs a released theme', async () => {
  const c = await themeOf(ids.C);
  assert.equal((await ops('psSelection', { id: ids.C, version: c.version, selectionOpen: true, allowChanges: true })).status, 409);
});

console.log('Organiser safeguards');

await check('a change from a stale organiser page is refused', async () => {
  const a = await themeOf(ids.A);
  ok(await ops('psThemeUpdate', { id: ids.A, version: a.version, name: 'Applied Security', description: 'Updated.', order: 1, capacity: 3 }));
  const stale = await ops('psThemeUpdate', { id: ids.A, version: a.version, name: 'Overwrite', description: '', order: 1, capacity: 9 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.state, 'stale');
  assert.equal((await themeOf(ids.A)).capacity, 3);
});

await check('capacity cannot drop below the teams already in a theme', async () => {
  const e = await themeOf(ids.E);
  const r = await ops('psThemeUpdate', { id: ids.E, version: e.version, name: 'Edge Cases', description: '', order: 4, capacity: 1 });
  assert.equal(r.status, 409);
  assert.ok(r.body.fields.capacity);
  ok(await ops('psThemeUpdate', { id: ids.E, version: e.version, name: 'Edge Cases', description: '', order: 4, capacity: 2 }));
});

await check('allocated PS and themes cannot be deleted, renamed, withdrawn or unpublished away', async () => {
  const e = await themeOf(ids.E);
  assert.equal((await ops('psStatementDelete', { id: ids.E, version: e.version, psId: 'EC-01' })).status, 409);
  assert.equal((await ops('psStatementSave', { id: ids.E, version: e.version, originalId: 'EC-01', statement: statement('EC-99', 'Renamed') })).status, 409);
  assert.equal((await ops('psThemeDelete', { id: ids.E, version: e.version })).status, 409);
  ok(await ops('psSelection', { id: ids.E, version: e.version, selectionOpen: false, allowChanges: true }));
  const closed = await themeOf(ids.E);
  assert.equal((await ops('psRelease', { id: ids.E, version: closed.version, released: false })).status, 409);
  // A draft PS nobody chose can be removed.
  let b = await themeOf(ids.B);
  b = (await ops('psStatementSave', { id: ids.B, version: b.version, originalId: null, statement: statement('BT-02', 'Spare') })).body.theme;
  ok(await ops('psStatementDelete', { id: ids.B, version: b.version, psId: 'BT-02' }));
});

console.log('Reassignment and team removal');

await check('reassignment needs a reason and respects theme capacity', async () => {
  const current = await allocation(T1);
  const noReason = await ops('psAssign', { teamId: T1, themeId: ids.E, psId: 'EC-01', reason: ' ', current: { themeId: current.themeId, psId: current.psId } });
  assert.equal(noReason.status, 400);
  const full = await ops('psAssign', { teamId: T1, themeId: ids.E, psId: 'EC-01', reason: 'Organiser test move', current: { themeId: current.themeId, psId: current.psId } });
  assert.equal(full.status, 409);
  assert.equal((await allocation(T1)).psId, 'BT-01');
  const hidden = await ops('psAssign', { teamId: T1, themeId: ids.C, psId: 'HD-01', reason: 'Into a hidden theme', current: { themeId: current.themeId, psId: current.psId } });
  assert.equal(hidden.status, 409, 'never into an unreleased theme');
});

await check('an organiser can move a team with a reason, even after selection closes; occupancy follows', async () => {
  const before = await allocation(T3);
  const inD = (await occupancy(ids.D)).occupied;
  const r = await ops('psAssign', { teamId: T3, themeId: ids.A, psId: 'AS-01', reason: 'Requested by the team', current: { themeId: before.themeId, psId: before.psId } });
  ok(r);
  assert.equal((await occupancy(ids.D)).occupied, inD - 1);
  const saved = await allocation(T3);
  assert.equal(saved.source, 'organiser');
  assert.equal(saved.reason, 'Requested by the team');
  assert.equal((await view('mate3a')).body.selection.byOrganiser, true);
  const stale = await ops('psAssign', { teamId: T3, themeId: ids.B, psId: 'BT-01', reason: 'Stale page', current: before });
  assert.equal(stale.status, 409);
  const notHackathon = await ops('psAssign', { teamId: (await token('ctflead')).uid, themeId: ids.A, psId: 'AS-01', reason: 'Wrong track', current: null });
  assert.equal(notHackathon.status, 409);
});

await check('an organiser can clear a team\'s choice with a reason, freeing its place', async () => {
  const before = await occupancy(ids.A);
  ok(await ops('psAssign', { teamId: T3, themeId: null, psId: null, reason: 'Team withdrew', current: { themeId: ids.A, psId: 'AS-01' } }));
  assert.equal(await allocation(T3), undefined);
  assert.equal((await occupancy(ids.A)).occupied, before.occupied - 1);
});

await check('removing a team releases its problem statement place in the same step', async () => {
  const before = await occupancy(ids.E);
  const holder = (await allocation(T4)) ? T4 : T5;
  assert.equal((await allocation(holder)).themeId, ids.E);
  ok(await call(admin, 'POST', '/api/admin?operation=remove', 'organiser', { id: holder }));
  assert.equal(await allocation(holder), undefined);
  assert.equal((await occupancy(ids.E)).occupied, before.occupied - 1);
  assert.equal((await registrationRef(db, holder).get()).exists, false);
});

await check('the activity log records every change, with actor and reason', async () => {
  const { activity, allocations, teams } = await overview();
  const actions = new Set(activity.map((e) => e.action));
  for (const action of ['theme-created', 'ps-draft-added', 'ps-draft-edited', 'theme-published', 'theme-released', 'selection-changed', 'team-chose', 'team-changed', 'organiser-moved', 'organiser-cleared', 'team-removed', 'theme-deleted']) {
    assert.ok(actions.has(action), `missing ${action}`);
  }
  const cleared = activity.find((e) => e.action === 'organiser-cleared');
  assert.equal(cleared.actor, 'organiser@example.com');
  assert.equal(cleared.reason, 'Team withdrew');
  assert.ok(activity.every((e, i) => i === 0 || activity[i - 1].at >= e.at), 'newest first');
  assert.ok(allocations.every((a) => teams.some((t) => t.id === a.teamId)), 'allocations belong to confirmed Hackathon teams');
});

await check('occupancy counters always match the allocations', async () => {
  const { themes, allocations } = await overview();
  for (const theme of themes) {
    const mine = allocations.filter((a) => a.themeId === theme.id);
    assert.equal(theme.occupied, mine.length, theme.draft.name);
    for (const [psId, n] of Object.entries(theme.counts)) assert.equal(n, mine.filter((a) => a.psId === psId).length);
  }
});

await check('the team page API is unchanged for a confirmed Hackathon team', async () => {
  const r = await call(team, 'GET', '/api/team', 'mate2a');
  assert.equal(r.body.state, 'onboarded');
  assert.equal(r.body.track, 'Hackathon');
});

console.log('CSV');

await check('CSV cells cannot run as spreadsheet formulas and are safely quoted', () => {
  assert.equal(csvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
  for (const lead of ['+', '-', '@', '\t', '\r', ' =', '＝']) assert.ok(csvCell(`${lead}1+1`).replace(/^"/, '').startsWith("'"), JSON.stringify(lead));
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('line\nbreak'), '"line\nbreak"');
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(12), '12');
  const text = csvText([['Team', 'PS'], ['=cmd|"/c calc"!A1', 'AS-01']]);
  assert.ok(text.startsWith('﻿Team,PS\r\n'));
  assert.ok(text.includes(`"'=cmd|""/c calc""!A1"`));
});

await wipe();
console.log(`\n${passed} checks passed.`);
process.exit(0);
