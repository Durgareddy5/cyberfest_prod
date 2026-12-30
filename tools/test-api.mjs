// End-to-end tests of the registration, team and login APIs against the Firebase emulators (never the live project).
// Start the Firestore emulator on 127.0.0.1:8180 and the Auth emulator on 127.0.0.1:9199, then run: npm run test:api
import assert from 'node:assert/strict';

const PROJECT = 'demo-cyberfest-2027';
Object.assign(process.env, {
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199',
  GCLOUD_PROJECT: PROJECT,
  ADMIN_EMAILS: 'organiser@example.com',
});
for (const name of ['FIREBASE_SERVICE_ACCOUNT', 'FIREBASE_SERVICE_ACCOUNT_FILE', 'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) delete process.env[name];

const { auth, database } = await import('../api/_firebase.js');
const registration = (await import('../api/registration.js')).handle;
const team = (await import('../api/team.js')).handle;
const me = (await import('../api/me.js')).handle;
const admin = (await import('../api/admin.js')).handle;
const { Timestamp } = await import('firebase-admin/firestore');
const { draftRef, memberRef, registrationRef, screenshotRef, utrRef } = await import('../api/_team.js');
const db = database();

await fetch(`http://127.0.0.1:8180/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://127.0.0.1:9199/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

const tokens = new Map();
async function token(name) {
  if (tokens.has(name)) return tokens.get(name);
  const email = `${name}@example.com`;
  const user = await auth().createUser({ email, emailVerified: true, displayName: name });
  const custom = await auth().createCustomToken(user.uid);
  const response = await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=test', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const { idToken } = await response.json();
  const entry = { idToken, uid: user.uid, email };
  tokens.set(name, entry);
  return entry;
}

async function call(handler, method, path, who, body) {
  const headers = {};
  if (who) headers.authorization = 'Bearer ' + (await token(who)).idToken;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await handler(new Request('http://localhost' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}

// Each test person has their own phone number: Hackathon teams refuse a number shared by two members.
const phoneOf = (name) => '9' + String([...name].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) % 1_000_000_000, 7)).padStart(9, '0');
const person = (name, extra = {}) => ({
  name: name[0].toUpperCase() + name.slice(1) + ' Test', email: `${name}@example.com`, phone: phoneOf(name),
  institution: 'CBIT', year: '3', degree: 'B.Tech', degreeOther: '', department: 'CSE', ...extra,
});
const teamOf = (track, teamName, names) => ({ track, teamName, teamSize: names.length, members: names.map((n) => person(n)) });
const open = (enabled = true) => db.doc('publicConfig/payment').set({ enabled, qrImageUrl: '/assets/registration-test-qr.svg', payeeName: 'Test payee' });

// A tiny stand-in for the JPG the browser sends (only the JPG signature and size are checked).
const jpeg = (fill) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, fill)]).toString('base64');
const shot = jpeg(1);

let passed = 0;
async function check(title, work) {
  await work();
  passed++;
  console.log('  ✓', title);
}

await open();
console.log('Registration');

await check('signed-out requests are refused', async () => {
  assert.equal((await call(registration, 'GET', '/api/registration?operation=start')).status, 401);
  assert.equal((await call(team, 'GET', '/api/team')).status, 401);
  assert.equal((await call(me, 'GET', '/api/me')).status, 401);
});

await check('a new leader can start', async () => {
  const r = await call(registration, 'GET', '/api/registration?operation=start', 'alice');
  assert.equal(r.body.state, 'new');
  assert.equal(r.body.config.open, true);
});

await check('reaching payment saves a draft and holds members; the leader is always the signed-in account', async () => {
  const body = teamOf('ctf', 'Byte Busters', ['someone-else', 'bob']);
  const r = await call(registration, 'POST', '/api/registration?operation=hold', 'alice', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.amount, 1000);
  assert.ok(r.body.holdUntil > Date.now() + 59 * 60_000);
  const draft = (await draftRef(db, (await token('alice')).uid).get()).data();
  assert.equal(draft.members[0].email, 'alice@example.com');
  assert.equal((await memberRef(db, 'bob@example.com').get()).data().status, 'held');
});

await check('an unpaid draft does not count: members see nothing, the leader is told to finish', async () => {
  assert.equal((await call(me, 'GET', '/api/me', 'bob')).body.role, 'none');
  assert.equal((await call(team, 'GET', '/api/team', 'bob')).body.state, 'none');
  assert.equal((await call(me, 'GET', '/api/me', 'alice')).body.role, 'draft');
  const start = await call(registration, 'GET', '/api/registration?operation=start', 'alice');
  assert.equal(start.body.state, 'draft');
  assert.equal(start.body.draft.teamName, 'Byte Busters');
});

await check('a held member cannot be added to another team', async () => {
  const r = await call(registration, 'POST', '/api/registration?operation=hold', 'carol', teamOf('ctf', 'Other Team', ['carol', 'bob']));
  assert.equal(r.status, 409);
  assert.match(r.body.fields['member-1-email'], /being added to another team/);
});

await check('an invalid UTR is refused', async () => {
  const r = await call(registration, 'POST', '/api/registration?operation=pay', 'alice', { transactionReference: '12345' });
  assert.equal(r.status, 400);
});

await check('a missing or non-JPG screenshot is refused', async () => {
  const missing = await call(registration, 'POST', '/api/registration?operation=pay', 'alice', { transactionReference: '111111111111' });
  assert.equal(missing.status, 400);
  assert.ok(missing.body.fields.paymentScreenshot);
  const png = 'data:image/png;base64,' + Buffer.alloc(300, 1).toString('base64');
  const wrong = await call(registration, 'POST', '/api/registration?operation=pay', 'alice', { transactionReference: '111111111111', paymentScreenshot: png });
  assert.equal(wrong.status, 400);
  const huge = jpeg(0).replace(/A+=*$/, '') + 'A'.repeat(1_000_000);
  assert.equal((await call(registration, 'POST', '/api/registration?operation=pay', 'alice', { transactionReference: '111111111111', paymentScreenshot: huge })).status, 413);
});

let aliceReference;
await check('submitting the UTR completes registration', async () => {
  const r = await call(registration, 'POST', '/api/registration?operation=pay', 'alice', { transactionReference: '111111111111', paymentScreenshot: shot });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.reference, /^CF27-[0-9A-F]{16}$/);
  assert.equal(r.body.track, 'CTF');
  aliceReference = r.body.reference;
  assert.equal((await draftRef(db, (await token('alice')).uid).get()).exists, false);
  const saved = (await registrationRef(db, (await token('alice')).uid).get()).data();
  assert.equal(saved.status, 'pending_verification');
  const proof = (await screenshotRef(db, (await token('alice')).uid).get()).data();
  assert.equal(proof.contentType, 'image/jpeg');
  assert.equal(proof.transactionReference, '111111111111');
  assert.equal(proof.size, 304);
});

console.log('Phone numbers within a team');

const withPhones = (track, teamName, names, phones) => ({ ...teamOf(track, teamName, names), members: names.map((n, i) => person(n, { phone: phones[i] })) });
const holdAs = (leader, body) => call(registration, 'POST', '/api/registration?operation=hold', leader, body);

await check('a Hackathon leader and member cannot share a phone number, even with spaces around it', async () => {
  const r = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi'], ['9000000001', ' 9000000001 ', '9000000003']));
  assert.equal(r.status, 400);
  assert.match(r.body.fields['member-0-phone'], /Member 02 also uses this number/);
  assert.match(r.body.fields['member-1-phone'], /Member 01 \(team lead\) also uses this number/);
  assert.equal(r.body.fields['member-2-phone'], undefined);
  assert.equal((await draftRef(db, (await token('pia')).uid).get()).exists, false, 'nothing is saved or held');
  assert.equal((await memberRef(db, 'quin@example.com').get()).exists, false);
});

await check('two teammates, or all five members, cannot share a phone number', async () => {
  const pair = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi', 'sam'], ['9000000001', '9000000002', '9000000002', '9000000004']));
  assert.equal(pair.status, 400);
  assert.deepEqual(Object.keys(pair.body.fields).sort(), ['member-1-phone', 'member-2-phone']);
  const all = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi', 'sam', 'tess'], Array(5).fill('9000000001')));
  assert.equal(all.status, 400);
  assert.equal(Object.keys(all.body.fields).filter((name) => name.endsWith('-phone')).length, 5);
});

await check('format errors stay as they were; a CTF team may still share a number', async () => {
  const bad = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi'], ['+919000000001', '+919000000001', '12345']));
  assert.match(bad.body.fields['member-0-phone'], /digits only/);
  assert.match(bad.body.fields['member-1-phone'], /digits only/);
  assert.match(bad.body.fields['member-2-phone'], /You entered 5 digits/);
  const ctf = await holdAs('pia', withPhones('ctf', 'Phone Ctf', ['pia', 'quin'], ['9000000001', '9000000001']));
  assert.equal(ctf.status, 200, JSON.stringify(ctf.body));
  assert.equal((await call(registration, 'POST', '/api/registration?operation=discard', 'pia', {})).status, 200);
});

await check('Hackathon teams of 3 and 5 with different numbers are held', async () => {
  const three = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi'], ['9000000001', '9000000002', '9000000003']));
  assert.equal(three.status, 200, JSON.stringify(three.body));
  const five = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi', 'sam', 'tess'], ['9000000001', '9000000002', '9000000003', '9000000004', '9000000005']));
  assert.equal(five.status, 200, JSON.stringify(five.body));
  assert.equal(five.body.amount, 2500);
});

await check('an older draft with a shared phone number is refused at payment and nothing is registered', async () => {
  const uid = (await token('pia')).uid;
  const draft = draftRef(db, uid);
  const saved = (await draft.get()).data();
  await draft.update({ members: saved.members.map((m, i) => (i === 2 ? { ...m, phone: saved.members[0].phone } : m)) });
  const start = await call(registration, 'GET', '/api/registration?operation=start', 'pia');
  assert.equal(start.body.state, 'draft', 'the leader can still open the draft to correct it');
  const r = await call(registration, 'POST', '/api/registration?operation=pay', 'pia', { transactionReference: '909090909090', paymentScreenshot: shot });
  assert.equal(r.status, 400);
  assert.match(r.body.fields['member-0-phone'], /Member 03 also uses/);
  assert.match(r.body.fields['member-2-phone'], /Member 01 \(team lead\) also uses/);
  assert.equal((await registrationRef(db, uid).get()).exists, false);
  assert.equal((await utrRef(db, '909090909090').get()).exists, false);
  assert.equal((await draft.get()).exists, true);
  // Correcting the members and continuing to payment again saves a valid draft that can be paid.
  const fixed = await holdAs('pia', withPhones('hackathon', 'Phone Team', ['pia', 'quin', 'ravi', 'sam', 'tess'], ['9000000001', '9000000002', '9000000003', '9000000004', '9000000005']));
  assert.equal(fixed.status, 200);
  assert.equal((await call(registration, 'POST', '/api/registration?operation=discard', 'pia', {})).status, 200);
  assert.equal((await memberRef(db, 'tess@example.com').get()).exists, false);
});

console.log('Team page');

await check('while under verification, members see only track, status and reference', async () => {
  assert.equal((await call(me, 'GET', '/api/me', 'bob')).body.role, 'team');
  const r = await call(team, 'GET', '/api/team', 'bob');
  assert.deepEqual(r.body, { state: 'pending', track: 'CTF', reference: aliceReference });
});

await check('a registered person cannot be added to another team (any track)', async () => {
  const r = await call(registration, 'POST', '/api/registration?operation=hold', 'carol', teamOf('hackathon', 'Hack Team', ['carol', 'bob', 'dave']));
  assert.equal(r.status, 409);
  assert.match(r.body.fields['member-1-email'], /already registered in a CTF team/);
});

await check('a registered person who opens registration is told they are already registered', async () => {
  const r = await call(registration, 'GET', '/api/registration?operation=start', 'bob');
  assert.deepEqual(r.body, { state: 'registered', track: 'CTF' });
});

await check('a UTR already used by another team is refused', async () => {
  assert.equal((await call(registration, 'POST', '/api/registration?operation=hold', 'dave', teamOf('hackathon', 'Hack Team', ['dave', 'erin', 'frank']))).status, 200);
  const r = await call(registration, 'POST', '/api/registration?operation=pay', 'dave', { transactionReference: '111111111111', paymentScreenshot: shot });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /already on record/);
});

await check('after the 60-minute hold expires, a member may be taken; the first leader is then told before paying', async () => {
  await memberRef(db, 'erin@example.com').update({ holdUntil: Timestamp.fromMillis(Date.now() - 1000) });
  const other = await call(registration, 'POST', '/api/registration?operation=hold', 'gina', teamOf('ctf', 'Gina Team', ['gina', 'erin']));
  assert.equal(other.status, 200, JSON.stringify(other.body));
  const r = await call(registration, 'POST', '/api/registration?operation=pay', 'dave', { transactionReference: '222222222222', paymentScreenshot: shot });
  assert.equal(r.status, 409);
  assert.match(r.body.fields['member-1-email'], /being added to another team/);
});

await check('removing a member from the draft releases them', async () => {
  assert.equal((await call(registration, 'POST', '/api/registration?operation=hold', 'dave', teamOf('hackathon', 'Hack Team', ['dave', 'frank', 'hank']))).status, 200);
  assert.equal((await memberRef(db, 'erin@example.com').get()).data().owner, (await token('gina')).uid);
  const r = await call(registration, 'POST', '/api/registration?operation=pay', 'dave', { transactionReference: '222222222222', paymentScreenshot: shot });
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

await check('cancelling a draft releases its members', async () => {
  assert.equal((await call(registration, 'POST', '/api/registration?operation=discard', 'gina', {})).status, 200);
  assert.equal((await memberRef(db, 'erin@example.com').get()).exists, false);
  assert.equal((await draftRef(db, (await token('gina')).uid).get()).exists, false);
});

await check('a rejected payment shows the reason and lets any member send a corrected UTR', async () => {
  await registrationRef(db, (await token('alice')).uid).update({ status: 'rejected', rejectionReason: 'UTR not found in our records.' });
  const seen = await call(team, 'GET', '/api/team', 'bob');
  assert.equal(seen.body.state, 'rejected');
  assert.equal(seen.body.reason, 'UTR not found in our records.');
  assert.equal(seen.body.canResubmit, true);
  assert.equal(seen.body.amount, 1000);
  assert.equal(seen.body.teamName, undefined);
  const r = await call(team, 'POST', '/api/team?operation=resubmit', 'bob', { transactionReference: '333333333333', paymentScreenshot: shot });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.state, 'pending');
  assert.equal((await utrRef(db, '111111111111').get()).exists, false, 'the rejected UTR is released');
  assert.equal((await utrRef(db, '333333333333').get()).exists, true);
  const proof = (await screenshotRef(db, (await token('alice')).uid).get()).data();
  assert.equal(proof.transactionReference, '333333333333', 'the new screenshot replaces the rejected one');
  assert.equal(proof.uploadedBy, 'bob@example.com');
});

await check('a corrected UTR cannot be sent twice', async () => {
  const r = await call(team, 'POST', '/api/team?operation=resubmit', 'alice', { transactionReference: '444444444444', paymentScreenshot: shot });
  assert.equal(r.status, 409);
});

await check('once onboarded, every member sees the full team page', async () => {
  await registrationRef(db, (await token('alice')).uid).update({ status: 'confirmed', verifiedAt: Timestamp.now() });
  const r = await call(team, 'GET', '/api/team', 'bob');
  assert.equal(r.body.state, 'onboarded');
  assert.equal(r.body.teamName, 'Byte Busters');
  assert.equal(r.body.trackName, 'Capture The Flag');
  assert.equal(r.body.utrEnding, '3333');
  assert.equal(r.body.members.length, 2);
  assert.equal(r.body.members[0].leader, true);
  assert.equal(r.body.members[1].you, true);
  assert.equal(r.body.members[0].you, false);
});

console.log('Closing and roles');

await check('organisers are recognised from ADMIN_EMAILS', async () => {
  const seen = (await call(me, 'GET', '/api/me', 'organiser')).body;
  assert.equal(seen.role, 'admin');
  assert.equal(seen.team, false);
});

await check('an organiser who is also on a registered team is told so, to choose a page', async () => {
  await memberRef(db, 'organiser@example.com').set({ status: 'registered' });
  const seen = (await call(me, 'GET', '/api/me', 'organiser')).body;
  assert.equal(seen.role, 'admin');
  assert.equal(seen.team, true);
  await memberRef(db, 'organiser@example.com').delete();
});

await check('after closing: no new registrations, drafts are discarded, payments refused', async () => {
  assert.equal((await call(registration, 'POST', '/api/registration?operation=hold', 'ivan', teamOf('ctf', 'Ivan Team', ['ivan']))).status, 200);
  await open(false);
  assert.equal((await call(me, 'GET', '/api/me', 'ivan')).body.role, 'none');
  assert.equal((await call(registration, 'POST', '/api/registration?operation=pay', 'ivan', { transactionReference: '555555555555', paymentScreenshot: shot })).status, 503);
  assert.equal((await call(registration, 'GET', '/api/registration?operation=start', 'ivan')).body.state, 'closed');
  assert.equal((await draftRef(db, (await token('ivan')).uid).get()).exists, false, 'draft discarded');
  assert.equal((await memberRef(db, 'ivan@example.com').get()).exists, false, 'hold released');
  assert.equal((await call(registration, 'POST', '/api/registration?operation=hold', 'jane', teamOf('ctf', 'Jane Team', ['jane']))).status, 503);
});

await check('after closing: a rejected team cannot send a new UTR, but still sees its status', async () => {
  await registrationRef(db, (await token('dave')).uid).update({ status: 'rejected', rejectionReason: 'Amount differs.' });
  const seen = await call(team, 'GET', '/api/team', 'frank');
  assert.equal(seen.body.state, 'rejected');
  assert.equal(seen.body.canResubmit, false);
  assert.equal(seen.body.amount, undefined);
  assert.equal((await call(team, 'POST', '/api/team?operation=resubmit', 'frank', { transactionReference: '666666666666', paymentScreenshot: shot })).status, 503);
});

console.log('Organiser');
const adminCall = (method, operation, who, body) => call(admin, method, `/api/admin?operation=${operation}`, who, body);

await check('only organisers can use the organiser API', async () => {
  assert.equal((await adminCall('GET', 'overview')).status, 401);
  const refused = await adminCall('GET', 'overview', 'bob');
  assert.equal(refused.status, 403);
  assert.equal((await adminCall('POST', 'confirm', 'alice', { id: (await token('alice')).uid, status: 'confirmed' })).status, 403);
});

await check('organisers can open registration', async () => {
  const r = await adminCall('POST', 'registration', 'organiser', { open: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.registration.open, true);
});

let lena;
const inviteUrl = 'https://chat.whatsapp.com/ExampleInvite123?mode=ac_t';
await check('only organisers can set a valid WhatsApp group invite', async () => {
  assert.equal((await adminCall('POST', 'whatsapp', 'bob', { url: inviteUrl })).status, 403);
  assert.equal((await call(admin, 'POST', '/api/admin?operation=whatsapp', null, { url: inviteUrl })).status, 401);
  assert.equal((await call(team, 'GET', '/api/team', 'alice')).body.whatsappUrl, undefined, 'nothing is shown before a link is set');
  assert.equal((await adminCall('POST', 'whatsapp', 'organiser', { url: `  ${inviteUrl} ` })).status, 200, 'pasted spaces are trimmed');
  for (const url of ['javascript:alert(1)', 'http://chat.whatsapp.com/ExampleInvite123', 'https://chat.whatsapp.com.example.org/test',
    'https://chat.whatsapp.com@example.org/test', 'https://chat.whatsapp.com/', 'https://chat.whatsapp.com/Example\nInvite',
    'https://chat.whatsapp.com/' + 'a'.repeat(512), '   ', null, 5, undefined]) {
    assert.equal((await adminCall('POST', 'whatsapp', 'organiser', { url })).status, 400, String(url));
  }
  // A refused link leaves the saved one in place.
  assert.equal((await adminCall('GET', 'overview', 'organiser')).body.whatsappUrl, inviteUrl);
  assert.equal((await call(team, 'GET', '/api/team', 'alice')).body.whatsappUrl, inviteUrl);
});

await check('the overview lists registered teams but never drafts', async () => {
  assert.equal((await call(registration, 'POST', '/api/registration?operation=hold', 'kate', teamOf('ctf', 'Kate Draft', ['kate']))).status, 200);
  assert.equal((await call(registration, 'POST', '/api/registration?operation=hold', 'lena', teamOf('hackathon', 'Lena Labs', ['lena', 'mia', 'noor']))).status, 200);
  const submitted = await call(registration, 'POST', '/api/registration?operation=pay', 'lena', { transactionReference: '777777777777', paymentScreenshot: shot });
  assert.equal(submitted.status, 201);
  assert.equal(submitted.body.whatsappUrl, inviteUrl);
  lena = (await token('lena')).uid;
  assert.equal((await call(team, 'GET', '/api/team', 'lena')).body.whatsappUrl, inviteUrl);
  assert.equal((await call(team, 'GET', '/api/team', 'mia')).body.whatsappUrl, inviteUrl);
  for (const [name, state] of [['kate', 'draft'], ['outsider', 'none']]) {
    const seen = (await call(team, 'GET', '/api/team', name)).body;
    assert.equal(seen.state, state);
    assert.equal(seen.whatsappUrl, undefined);
  }
  const r = await adminCall('GET', 'overview', 'organiser');
  assert.equal(r.status, 200);
  const names = r.body.teams.map((t) => t.teamName);
  assert.ok(names.includes('Lena Labs'));
  assert.ok(!names.includes('Kate Draft'), 'drafts are never listed');
  const listed = r.body.teams.find((t) => t.id === lena);
  assert.equal(listed.status, 'pending_verification');
  assert.equal(listed.utr, '777777777777');
  assert.equal(listed.members.length, 3);
});

await check('organisers see the payment screenshot', async () => {
  const r = await adminCall('GET', `screenshot&id=${lena}`, 'organiser');
  assert.equal(r.status, 200);
  assert.ok(r.body.image.startsWith('data:image/jpeg;base64,'));
  assert.equal(r.body.transactionReference, '777777777777');
  assert.equal(r.body.uploadedBy, 'lena@example.com');
});

await check('a rejection needs a reason, and decisions on a changed team are refused', async () => {
  assert.equal((await adminCall('POST', 'reject', 'organiser', { id: lena, status: 'pending_verification', reason: ' ' })).status, 400);
  const stale = await adminCall('POST', 'confirm', 'organiser', { id: lena, status: 'rejected' });
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /waiting for verification/);
});

await check('rejecting shows the reason to the team', async () => {
  const r = await adminCall('POST', 'reject', 'organiser', { id: lena, status: 'pending_verification', reason: 'UTR not in the statement.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.team.status, 'rejected');
  assert.equal(r.body.team.rejectedBy, 'organiser@example.com');
  const seen = await call(team, 'GET', '/api/team', 'mia');
  assert.equal(seen.body.state, 'rejected');
  assert.equal(seen.body.whatsappUrl, undefined);
  assert.equal(seen.body.reason, 'UTR not in the statement.');
  const again = await adminCall('POST', 'reject', 'organiser', { id: lena, status: 'pending_verification', reason: 'Twice.' });
  assert.equal(again.status, 409, 'a second organiser cannot reject it again');
  assert.match(again.body.error, /rejected by organiser@example.com/);
});

await check('a corrected payment returns the invite straight away; a new rejection hides it again', async () => {
  const sent = await call(team, 'POST', '/api/team?operation=resubmit', 'mia', { transactionReference: '777777777778', paymentScreenshot: shot });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.state, 'pending');
  assert.equal(sent.body.whatsappUrl, inviteUrl);
  for (const name of ['lena', 'mia', 'noor']) assert.equal((await call(team, 'GET', '/api/team', name)).body.whatsappUrl, inviteUrl);
  assert.equal((await adminCall('POST', 'reject', 'organiser', { id: lena, status: 'pending_verification', reason: 'Still not in the statement.' })).status, 200);
  for (const name of ['lena', 'mia', 'noor']) {
    const seen = (await call(team, 'GET', '/api/team', name)).body;
    assert.equal(seen.state, 'rejected');
    assert.equal(seen.whatsappUrl, undefined);
  }
});

await check('a rejected payment can still be confirmed: the team is onboarded', async () => {
  const r = await adminCall('POST', 'confirm', 'organiser', { id: lena, status: 'rejected' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.team.status, 'confirmed');
  assert.equal(r.body.team.verifiedBy, 'organiser@example.com');
  assert.equal(r.body.team.rejectionReason, '');
  const seen = await call(team, 'GET', '/api/team', 'noor');
  assert.equal(seen.body.state, 'onboarded');
  assert.equal(seen.body.teamName, 'Lena Labs');
  assert.equal(seen.body.whatsappUrl, inviteUrl);
  assert.equal((await adminCall('POST', 'confirm', 'organiser', { id: lena, status: 'confirmed' })).status, 409);
});

await check('changing and clearing the invite updates already verified teams', async () => {
  const url = 'https://chat.whatsapp.com/NewInvite123';
  assert.equal((await adminCall('POST', 'whatsapp', 'organiser', { url })).status, 200);
  assert.equal((await call(team, 'GET', '/api/team', 'lena')).body.whatsappUrl, url);
  assert.equal((await adminCall('POST', 'whatsapp', 'organiser', { url: '' })).status, 200);
  assert.equal((await call(team, 'GET', '/api/team', 'noor')).body.whatsappUrl, undefined);
  assert.equal((await adminCall('GET', 'overview', 'organiser')).body.whatsappUrl, '');
});

await check('rejected teams can be removed in bulk only after closing', async () => {
  assert.equal((await adminCall('POST', 'removeRejected', 'organiser', {})).status, 409);
  const closed = await adminCall('POST', 'registration', 'organiser', { open: false });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.registration.open, false);
  assert.ok(closed.body.discarded >= 1, 'unpaid drafts are discarded');
  assert.equal((await draftRef(db, (await token('kate')).uid).get()).exists, false);
  assert.equal((await memberRef(db, 'kate@example.com').get()).exists, false, 'its reservation is released');
  const r = await adminCall('POST', 'removeRejected', 'organiser', {});
  assert.equal(r.status, 200);
  assert.equal(r.body.removed, 1);
  assert.equal((await registrationRef(db, (await token('dave')).uid).get()).exists, false);
  assert.equal((await memberRef(db, 'frank@example.com').get()).exists, false, 'its members are freed');
  assert.equal((await call(team, 'GET', '/api/team', 'frank')).body.state, 'none');
});

await check('removing a team deletes its payment records and frees its members', async () => {
  const r = await adminCall('POST', 'remove', 'organiser', { id: lena });
  assert.equal(r.status, 200);
  assert.equal((await registrationRef(db, lena).get()).exists, false);
  assert.equal((await utrRef(db, '777777777777').get()).exists, false);
  assert.equal((await screenshotRef(db, lena).get()).exists, false);
  assert.equal((await memberRef(db, 'mia@example.com').get()).exists, false);
  assert.equal((await adminCall('POST', 'remove', 'organiser', { id: lena })).status, 404);
  const listed = (await adminCall('GET', 'overview', 'organiser')).body.teams.map((t) => t.teamName);
  assert.ok(!listed.includes('Lena Labs'));
  assert.ok(listed.includes('Byte Busters'), 'other teams are untouched');
});

console.log(`\n${passed} checks passed.`);
process.exit(0);
