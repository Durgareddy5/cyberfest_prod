// Seed the LOCAL Auth + Firestore emulators with fake accounts and teams for trying the portal.
// Never points at a real project: it only talks to 127.0.0.1 with the emulator's "owner" bypass token.
// Run (emulators already started): node tools/seed-portal.mjs      (WIPES the emulators, then seeds)
//                                  node tools/seed-portal.mjs --config-only [--payments-off]   (keeps data)
const PROJECT = 'demo-cyberfest-2027';
const AUTH = 'http://127.0.0.1:9099';
const FS = `http://127.0.0.1:8180/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

// Test-only password for every seeded account (emulator data, never a real credential).
export const PASSWORD = 'cyberfest-test-1';

const accounts = {
  admin: { email: 'admin@example.test', verified: true },
  lead: { email: 'lead@example.test', verified: true },
  member: { email: 'member@example.test', verified: true },
  invited: { email: 'invited@example.test', verified: true },
  ctflead: { email: 'ctf.lead@example.test', verified: true },
  ctf2: { email: 'ctf2.lead@example.test', verified: true },
  hack2: { email: 'hack2.lead@example.test', verified: true },
  newbie: { email: 'newbie@example.test', verified: true },
  unverified: { email: 'unverified@example.test', verified: false },
};

async function call(url, body, headers = { 'Content-Type': 'application/json' }, method = 'POST') {
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(`${method} ${url}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

// Firestore REST value encoding.
function value(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (typeof v === 'number') return { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
}
const put = (path, data) => call(`${FS}/${path}`, { fields: value(data).mapValue.fields }, OWNER, 'PATCH');

const ago = (h) => new Date(Date.now() - h * 3600e3);
const person = (name, email, i = 0) => ({ name, email, phone: `98765432${String(10 + i).slice(-2)}`, institution: 'Example Institute of Technology', year: String((i % 4) + 1), degree: 'B.Tech', degreeOther: '', department: 'Computer Science' });

// --config-only: set ONLY publicConfig/portal (registration open, test payee, payment on or off) and keep every
// account, team and UTR already in the emulators. Add --payments-off to test the payment pause.
const LOCAL_CONFIG = { registrationOpen: true, paymentEnabled: !process.argv.includes('--payments-off'), payeeName: 'Digital Defence Club (test)' };
async function configOnly() {
  const url = `${FS}/publicConfig/portal`;
  const existing = await fetch(url, { headers: OWNER });
  if (existing.status === 404) await put('publicConfig/portal', { currentRelease: null, releasedAt: null, ...LOCAL_CONFIG, lastActivityId: 'seed' });
  else if (existing.ok) {
    const mask = Object.keys(LOCAL_CONFIG).map((k) => `updateMask.fieldPaths=${k}`).join('&');
    await call(`${url}?${mask}`, { fields: value(LOCAL_CONFIG).mapValue.fields }, OWNER, 'PATCH');
  } else throw Error(`Could not reach the Firestore emulator (${existing.status}). Start the emulators first.`);
  console.log(`Local publicConfig/portal: registration open, payment ${LOCAL_CONFIG.paymentEnabled ? 'ON' : 'PAUSED'}, payee "${LOCAL_CONFIG.payeeName}". Accounts and teams were not touched.`);
}

async function main() {
  if (process.argv.includes('--config-only')) return configOnly();
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`${FS.replace('/v1/', '/emulator/v1/')}`, { method: 'DELETE' });

  const uid = {};
  for (const [key, a] of Object.entries(accounts)) {
    const r = await call(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, { email: a.email, password: PASSWORD, returnSecureToken: true });
    uid[key] = r.localId;
    if (a.verified) await call(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { localId: r.localId, emailVerified: true }, OWNER);
  }

  await put('publicConfig/portal', { currentRelease: null, releasedAt: null, registrationOpen: true, paymentEnabled: true, payeeName: 'Digital Defence Club (test)', lastActivityId: 'seed' });
  await put(`admins/${uid.admin}`, { email: accounts.admin.email, grantedBy: 'seed', grantedAt: ago(48), lastActivityId: 'seed' });
  for (const [key, a] of Object.entries(accounts)) if (a.verified) await put(`users/${uid[key]}`, { email: a.email, teamId: null, createdAt: ago(40) });

  const teams = [
    { id: 'seedHackA1', lead: 'lead', track: 'hackathon', name: 'Null Pointer Pack', status: 'pending_verification', utr: '402188761093',
      people: [['Aarav Rao', accounts.lead.email], ['Meera Iyer', accounts.member.email], ['Kabir Shah', accounts.invited.email], ['Sana Qureshi', 'sana@example.test']], linked: { 1: 'member' } },
    { id: 'seedCtfB2', lead: 'ctflead', track: 'ctf', name: 'Root Cause', status: 'confirmed', utr: '318204556712',
      people: [['Dev Malhotra', accounts.ctflead.email], ['Isha Nair', 'isha@example.test']] },
    { id: 'seedCtfC3', lead: 'ctf2', track: 'ctf', name: 'Packet Sniffers', status: 'awaiting_payment', utr: null,
      people: [['Rohan Das', accounts.ctf2.email], ['Tara Menon', 'tara@example.test'], ['Vikram Rao', 'vikram@example.test']] },
    { id: 'seedHackD4', lead: 'hack2', track: 'hackathon', name: 'Stack Smashers', status: 'needs_correction', utr: '220931874401', note: 'No payment found for this UTR.',
      people: [['Neha Pillai', accounts.hack2.email], ['Arjun Bose', 'arjun@example.test'], ['Zoya Khan', 'zoya@example.test']] },
  ];
  for (const t of teams) {
    const size = t.people.length;
    const links = { 0: uid[t.lead] };
    for (const [slot, key] of Object.entries(t.linked || {})) links[slot] = uid[key];
    const reference = `CF27-${t.track === 'ctf' ? 'C' : 'H'}-${t.id.slice(-6).toUpperCase()}`;
    await put(`teamRefs/${reference}`, { teamId: t.id }); // reserved, as registration does
    await put(`teams/${t.id}`, {
      name: t.name, track: t.track, teamSize: size, amount: size * 500, status: t.status, paymentVersion: t.utr ? 1 : 0,
      reference, leadUid: uid[t.lead], links,
      roster: t.people.map((p) => p[0]), utr: t.utr, correctionNote: t.note || '', createdAt: ago(30), updatedAt: ago(2),
      paymentReportedAt: t.utr ? ago(3) : null, confirmedAt: t.status === 'confirmed' ? ago(1) : null, lastActivityId: null,
    });
    await put(`teams/${t.id}/private/contact`, { members: t.people.map(([n, e], i) => person(n, e, i)) });
    for (const key of Object.values({ 0: t.lead, ...(t.linked || {}) })) await put(`users/${uid[key]}`, { email: accounts[key].email, teamId: t.id, createdAt: ago(40) });
    for (let i = 1; i < size; i++) await put(`invites/${t.id}_${i}`, { teamId: t.id, slot: String(i), email: t.people[i][1], teamName: t.name });
    if (t.utr && t.status !== 'needs_correction') await put(`utrs/${t.utr}`, { teamId: t.id, at: ago(3) });
  }

  const drafts = [
    ['HX-01', 'Phishing triage assistant', 'Email security', 'Build a tool that helps a small IT team sort reported phishing emails by risk and explain why.', 'Works on exported .eml files. No external paid APIs.', 'Working prototype, 3-minute demo, short write-up.'],
    ['HX-02', 'Campus device inventory', 'Asset visibility', 'Give a college IT office a live view of devices on a lab network and flag unknown ones.', 'Passive discovery only. Respect privacy of personal devices.', 'Prototype and a one-page threat model.'],
    ['HX-03', 'Log anomaly explainer', 'Detection', 'Turn raw web server logs into plain-language alerts a non-specialist can act on.', 'Handle at least 100k log lines.', 'Prototype, sample dataset, demo.'],
  ];
  for (const [psId, title, category, description, requirements, deliverables] of drafts) {
    await put(`psDrafts/${psId}`, { psId, title, category, description, requirements, deliverables, selected: psId !== 'HX-03', updatedAt: ago(5), updatedBy: uid.admin, lastActivityId: 'seed' });
  }

  console.log('Seeded the local emulators (fake data). Accounts, all with the test password in tools/seed-portal.mjs:');
  for (const [key, a] of Object.entries(accounts)) console.log(`  ${a.email.padEnd(26)} ${key}${a.verified ? '' : ' (email not confirmed)'}`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
