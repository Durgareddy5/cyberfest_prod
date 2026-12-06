// Firestore security-rules tests. Fake data only, emulator only.
// These tests CLEAR the emulator's Firestore data, so they run on their own throwaway emulator and project id
// (firebase.rules-test.json: port 8280, project demo-cf27-rules-test), never the demo project you browse.
// Run from the repo root:
//   npx --yes firebase-tools@15.37.0 emulators:exec --config firebase.rules-test.json --only firestore --project demo-cf27-rules-test "npm --prefix dev run test:rules"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collection, collectionGroup, query, where, serverTimestamp } from 'firebase/firestore';

const PROJECT = process.env.RULES_TEST_PROJECT || 'demo-cf27-rules-test';
if (PROJECT === 'demo-cyberfest-2027') throw Error('Refusing to clear the demo project used for browsing. Use a separate project id.');
const [EMU_HOST, EMU_PORT] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280').split(':');
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: EMU_HOST, port: Number(EMU_PORT) },
  });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, email] of Object.entries(PEOPLE)) await setDoc(doc(db, 'users', uid), { email, teamId: null, createdAt: new Date() });
    await setDoc(doc(db, 'admins', 'admin'), { email: PEOPLE.admin, grantedBy: 'console', grantedAt: new Date(), lastActivityId: 'seed' });
    await setDoc(doc(db, 'publicConfig', 'portal'), { currentRelease: null, releasedAt: null, registrationOpen: true, paymentEnabled: true, payeeName: 'Test payee', lastActivityId: 'seed' });
  });
});

const PEOPLE = { lead: 'lead@example.edu', mem: 'mem@example.edu', other: 'other@example.edu', admin: 'admin@example.edu', lead2: 'lead2@example.edu' };
const as = (uid, verified = true) => env.authenticatedContext(uid, { email: PEOPLE[uid] || `${uid}@example.edu`, email_verified: verified }).firestore();
const member = (name, email) => ({ name, email, phone: '9876543210', institution: 'Test Institute', year: '2', degree: 'B.Tech', degreeOther: '', department: 'CSE' });

function teamData(uid, { track = 'hackathon', size = 3, name = 'Null Pointer Pack' } = {}) {
  const roster = ['Lead Person', 'Member One', 'Member Two', 'Member Three', 'Member Four'].slice(0, size);
  return {
    name, track, teamSize: size, amount: size * 500, status: 'awaiting_payment',
    reference: (track === 'ctf' ? 'CF27-C-' : 'CF27-H-') + 'AB12CD', leadUid: uid, links: { 0: uid }, roster,
    utr: null, correctionNote: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    paymentReportedAt: null, confirmedAt: null, lastActivityId: null,
  };
}
function contactData(size = 3, leadEmail = PEOPLE.lead) {
  const names = ['Lead Person', 'Member One', 'Member Two', 'Member Three', 'Member Four'];
  const emails = [leadEmail, PEOPLE.mem, 'two@example.edu', 'three@example.edu', 'four@example.edu'];
  return { members: names.slice(0, size).map((n, i) => member(n, emails[i])) };
}
function createTeamBatch(db, uid, teamId, opts = {}, contact = contactData(opts.size ?? 3, PEOPLE[uid])) {
  const b = writeBatch(db);
  const data = teamData(uid, opts);
  b.set(doc(db, 'teams', teamId), data);
  b.set(doc(db, 'teamRefs', data.reference), { teamId });
  b.set(doc(db, 'teams', teamId, 'private', 'contact'), contact);
  b.update(doc(db, 'users', uid), { teamId });
  return b;
}
async function seedTeam(teamId = 't1', uid = 'lead', extra = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'teams', teamId), { ...teamData(uid), createdAt: new Date(), updatedAt: new Date(), ...extra });
    await setDoc(doc(db, 'teams', teamId, 'private', 'contact'), contactData(3, PEOPLE[uid]));
    await updateDoc(doc(db, 'users', uid), { teamId });
    await setDoc(doc(db, 'invites', `${teamId}_1`), { teamId, slot: '1', email: PEOPLE.mem, teamName: 'Null Pointer Pack' });
  });
}
function reportUtr(db, teamId, utr, version = 1) {
  const b = writeBatch(db);
  b.update(doc(db, 'teams', teamId), { status: 'pending_verification', utr, paymentVersion: version, paymentReportedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  b.set(doc(db, 'utrs', utr), { teamId, at: serverTimestamp() });
  return b;
}
function adminLog(b, db, action, targetType, targetId, id) {
  b.set(doc(db, 'activity', id), { actorUid: 'admin', actorEmail: PEOPLE.admin, action, targetType, targetId, summary: action, at: serverTimestamp() });
  return id;
}
// Stage each statement (own write), then publish manifest + config pointer + activity entry in one batch.
async function publishRelease(db, uid, rid, items, configExtra = {}) {
  for (const it of items) await setDoc(doc(db, 'psReleases', rid, 'items', it.psId), it);
  const r = writeBatch(db);
  r.set(doc(db, 'activity', rid + '-log'), { actorUid: uid, actorEmail: PEOPLE[uid], action: 'statements.release', targetType: 'release', targetId: rid, summary: '1', at: serverTimestamp() });
  r.set(doc(db, 'psReleases', rid), { psIds: items.map((i) => i.psId), releasedAt: serverTimestamp(), releasedBy: uid, lastActivityId: rid + '-log' });
  r.update(doc(db, 'publicConfig', 'portal'), { currentRelease: rid, releasedAt: serverTimestamp(), lastActivityId: rid + '-log', ...configExtra });
  return r.commit();
}
function confirmBatch(db, teamId, id, { utr, amount = 1500, version = 1 }) {
  const b = writeBatch(db);
  adminLog(b, db, 'payment.confirm', 'team', teamId, id);
  b.update(doc(db, 'teams', teamId), { status: 'confirmed', confirmedAt: serverTimestamp(), updatedAt: serverTimestamp(), lastActivityId: id,
    confirmedUtr: utr, confirmedAmount: amount, confirmedVersion: version });
  return b;
}

// ---------- accounts ----------
test('unverified account cannot create its user record or a team', async () => {
  const db = as('newbie', false);
  await assertFails(setDoc(doc(db, 'users', 'newbie'), { email: 'newbie@example.edu', teamId: null, createdAt: serverTimestamp() }));
});
test('verified account creates only its own user record', async () => {
  const db = as('newbie');
  await assertSucceeds(setDoc(doc(db, 'users', 'newbie'), { email: 'newbie@example.edu', teamId: null, createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'users', 'someoneelse'), { email: 'newbie@example.edu', teamId: null, createdAt: serverTimestamp() }));
});
test('participant cannot grant themselves admin rights', async () => {
  const db = as('lead');
  await assertFails(setDoc(doc(db, 'admins', 'lead'), { email: PEOPLE.lead, grantedBy: 'lead', grantedAt: serverTimestamp(), lastActivityId: 'x' }));
});

// ---------- team creation ----------
test('lead creates a valid team in one batch', async () => {
  await assertSucceeds(createTeamBatch(as('lead'), 'lead', 't1').commit());
});
test('rejects wrong fee, wrong team size and a second team', async () => {
  const db = as('lead');
  const b1 = writeBatch(db);
  b1.set(doc(db, 'teams', 'bad1'), { ...teamData('lead'), amount: 500 });
  b1.set(doc(db, 'teams', 'bad1', 'private', 'contact'), contactData());
  b1.update(doc(db, 'users', 'lead'), { teamId: 'bad1' });
  await assertFails(b1.commit());
  await assertFails(createTeamBatch(db, 'lead', 'bad2', { track: 'ctf', size: 4 }, contactData(4)).commit());
  await assertSucceeds(createTeamBatch(db, 'lead', 't1').commit());
  await assertFails(createTeamBatch(db, 'lead', 't2').commit()); // retry / second team
});
test('no team can be created while registration is closed', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), 'publicConfig', 'portal'), { registrationOpen: false }); });
  await assertFails(createTeamBatch(as('lead'), 'lead', 't1').commit());
});
test('lead contact must be the lead\'s own verified email', async () => {
  await assertFails(createTeamBatch(as('lead'), 'lead', 't1', {}, contactData(3, 'someone@example.edu')).commit());
});

// ---------- reading ----------
test('participant cannot read another team, its contacts or list teams', async () => {
  await seedTeam('t1', 'lead');
  const db = as('other');
  await assertFails(getDoc(doc(db, 'teams', 't1')));
  await assertFails(getDoc(doc(db, 'teams', 't1', 'private', 'contact')));
  await assertFails(getDocs(collection(db, 'teams')));
  await assertFails(getDocs(collectionGroup(db, 'private')));
  await assertSucceeds(getDoc(doc(as('lead'), 'teams', 't1')));
  await assertSucceeds(getDoc(doc(as('lead'), 'teams', 't1', 'private', 'contact')));
});

// ---------- member linking ----------
test('typing an email grants nothing: only the matching verified account can link', async () => {
  await seedTeam('t1', 'lead');
  const link = (uid, slot = '1') => {
    const db = as(uid);
    const b = writeBatch(db);
    b.update(doc(db, 'teams', 't1'), { [`links.${slot}`]: uid, updatedAt: serverTimestamp() });
    b.update(doc(db, 'users', uid), { teamId: 't1' });
    return b.commit();
  };
  await assertFails(link('other'));            // not invited
  await assertFails(linkUnverified());           // right email, not confirmed
  await assertFails(link('mem', '2'));         // invite is for slot 1
  await assertSucceeds(link('mem'));
  await assertSucceeds(getDoc(doc(as('mem'), 'teams', 't1')));
  await assertFails(getDoc(doc(as('mem'), 'teams', 't1', 'private', 'contact'))); // members see names only
  await assertFails(updateDoc(doc(as('mem'), 'teams', 't1'), { name: 'Hijacked', updatedAt: serverTimestamp() }));

  async function linkUnverified() {
    const db = env.authenticatedContext('mem', { email: PEOPLE.mem, email_verified: false }).firestore();
    const b = writeBatch(db);
    b.update(doc(db, 'teams', 't1'), { 'links.1': 'mem', updatedAt: serverTimestamp() });
    b.update(doc(db, 'users', 'mem'), { teamId: 't1' });
    return b.commit();
  }
});
test('invite visible to the invited email only, and lead can only invite roster emails', async () => {
  await seedTeam('t1', 'lead');
  await assertSucceeds(getDocs(query(collection(as('mem'), 'invites'), where('email', '==', PEOPLE.mem))));
  await assertFails(getDocs(query(collection(as('other'), 'invites'), where('email', '==', PEOPLE.mem))));
  const inv = (email, teamName = 'Null Pointer Pack') => ({ teamId: 't1', slot: '2', email, teamName });
  await assertFails(setDoc(doc(as('lead'), 'invites', 't1_2'), inv(PEOPLE.other)));
  await assertFails(setDoc(doc(as('lead'), 'invites', 't1_2'), inv('two@example.edu', 'Fake name')));
  await assertSucceeds(setDoc(doc(as('lead'), 'invites', 't1_2'), inv('two@example.edu')));
  await assertFails(setDoc(doc(as('other'), 'invites', 't1_2x'), inv(PEOPLE.other)));
});

// ---------- payments ----------
test('lead reports a UTR; duplicate UTR across teams is rejected', async () => {
  await seedTeam('t1', 'lead');
  await seedTeam('t2', 'lead2');
  await assertSucceeds(reportUtr(as('lead'), 't1', '012345678901').commit());
  await assertFails(reportUtr(as('lead2'), 't2', '012345678901').commit());
  await assertSucceeds(reportUtr(as('lead2'), 't2', '012345678902').commit());
});
test('payment pause blocks UTR reports; a report never confirms payment; no resubmission while pending', async () => {
  await seedTeam('t1', 'lead');
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'publicConfig', 'portal'), { paymentEnabled: false }));
  await assertFails(reportUtr(as('lead'), 't1', '012345678901').commit());
  const lead = as('lead');
  const lone = writeBatch(lead); // a UTR claim without the matching team update
  lone.set(doc(lead, 'utrs', '012345678901'), { teamId: 't1', at: serverTimestamp() });
  await assertFails(lone.commit());
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'publicConfig', 'portal'), { paymentEnabled: true }));
  const selfConfirm = writeBatch(lead);
  selfConfirm.update(doc(lead, 'teams', 't1'), { status: 'confirmed', utr: '012345678901', paymentVersion: 1, paymentReportedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  selfConfirm.set(doc(lead, 'utrs', '012345678901'), { teamId: 't1', at: serverTimestamp() });
  await assertFails(selfConfirm.commit());
  await assertSucceeds(reportUtr(as('lead'), 't1', '012345678901').commit());
  await assertFails(reportUtr(as('lead'), 't1', '012345678902', 2).commit()); // retry while pending: no second claim
  await env.withSecurityRulesDisabled(async (ctx) => {
    const t = (await getDoc(doc(ctx.firestore(), 'teams', 't1'))).data();
    assert.equal(t.status, 'pending_verification');
    assert.equal((await getDoc(doc(ctx.firestore(), 'utrs', '012345678902'))).exists(), false);
  });
});
test('UTR must be 12 digits and only the lead may report it', async () => {
  await seedTeam('t1', 'lead');
  await assertFails(reportUtr(as('lead'), 't1', '12345').commit());
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await updateDoc(doc(db, 'teams', 't1'), { 'links.1': 'mem' });
    await updateDoc(doc(db, 'users', 'mem'), { teamId: 't1' });
  });
  await assertFails(reportUtr(as('mem'), 't1', '012345678901').commit());
});
test('participant cannot confirm payment, change fee/track or read UTR claims', async () => {
  await seedTeam('t1', 'lead');
  await assertSucceeds(reportUtr(as('lead'), 't1', '012345678901').commit());
  const db = as('lead');
  await assertFails(updateDoc(doc(db, 'teams', 't1'), { status: 'confirmed', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'teams', 't1'), { amount: 0, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'teams', 't1'), { track: 'ctf', updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(db, 'utrs', '012345678901')));
});
test('admin confirms with an activity entry; without one it is rejected', async () => {
  await seedTeam('t1', 'lead');
  await assertSucceeds(reportUtr(as('lead'), 't1', '012345678901').commit());
  const db = as('admin');
  await assertFails(updateDoc(doc(db, 'teams', 't1'), { status: 'confirmed', confirmedAt: serverTimestamp(), updatedAt: serverTimestamp(), lastActivityId: 'nolog' }));
  await assertSucceeds(confirmBatch(db, 't1', 'a1', { utr: '012345678901' }).commit());
  await assertFails(updateDoc(doc(db, 'activity', 'a1'), { summary: 'edited' }));
  await assertFails(deleteDoc(doc(db, 'activity', 'a1')));
  await assertFails(getDocs(collection(as('lead'), 'activity')));
});
test('correction frees the UTR claim and lead can resubmit', async () => {
  await seedTeam('t1', 'lead');
  await assertSucceeds(reportUtr(as('lead'), 't1', '012345678901').commit());
  const db = as('admin');
  const b = writeBatch(db);
  const id = adminLog(b, db, 'payment.correction', 'team', 't1', 'a2');
  b.update(doc(db, 'teams', 't1'), { status: 'needs_correction', correctionNote: 'No payment found for this UTR.', updatedAt: serverTimestamp(), lastActivityId: id });
  b.delete(doc(db, 'utrs', '012345678901'));
  await assertSucceeds(b.commit());
  await assertSucceeds(reportUtr(as('lead'), 't1', '012345678909', 2).commit());
});
test('fee-sensitive admin edit on a paid team forces needs_correction', async () => {
  await seedTeam('t1', 'lead', { status: 'confirmed', utr: '012345678901' });
  const db = as('admin');
  const edit = (status, id) => {
    const b = writeBatch(db);
    adminLog(b, db, 'team.edit', 'team', 't1', id);
    b.update(doc(db, 'teams', 't1'), { teamSize: 4, amount: 2000, roster: ['Lead Person', 'Member One', 'Member Two', 'Member Three'],
      status, correctionNote: 'Team grew to 4: pay ₹500 more.', updatedAt: serverTimestamp(), lastActivityId: id });
    return b.commit();
  };
  await assertFails(edit('confirmed', 'a3'));
  await assertSucceeds(edit('needs_correction', 'a4'));
});

// ---------- problem statements ----------
const PS = { psId: 'HX-01', title: 'Phishing triage assistant', category: 'Email security', description: 'Sample statement description.', requirements: 'R', deliverables: 'D' };
async function seedHackathonMember() {
  await seedTeam('t1', 'lead');
}
test('drafts are unreadable by participants and only admins can publish', async () => {
  await seedHackathonMember();
  const adb = as('admin');
  const b = writeBatch(adb);
  const id = adminLog(b, adb, 'statement.create', 'statement', 'HX-01', 'a5');
  b.set(doc(adb, 'psDrafts', 'HX-01'), { ...PS, selected: true, updatedAt: serverTimestamp(), updatedBy: 'admin', lastActivityId: id });
  await assertSucceeds(b.commit());
  await assertFails(getDoc(doc(as('lead'), 'psDrafts', 'HX-01')));
  await assertFails(getDocs(collection(as('lead'), 'psDrafts')));

  await assertFails(publishRelease(as('lead'), 'lead', 'r0', [PS]));
  await assertSucceeds(publishRelease(adb, 'admin', 'r1', [PS]));
  await assertSucceeds(getDoc(doc(as('lead'), 'psReleases', 'r1')));
  await assertSucceeds(getDoc(doc(as('lead'), 'psReleases', 'r1', 'items', 'HX-01')));
  await assertFails(getDoc(doc(as('other'), 'psReleases', 'r1', 'items', 'HX-01')));
  await assertSucceeds(getDoc(doc(as('lead'), 'publicConfig', 'portal')));
  await assertFails(getDoc(doc(as('other'), 'psReleases', 'r1')));                 // no team
  await assertFails(updateDoc(doc(adb, 'psReleases', 'r1'), { items: [] }));       // frozen
});
test('CTF teams cannot read Hackathon statements', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'teams', 'c1'), { ...teamData('lead', { track: 'ctf', size: 2 }), reference: 'CF27-C-AB12CD', createdAt: new Date(), updatedAt: new Date() });
    await updateDoc(doc(db, 'users', 'lead'), { teamId: 'c1' });
    await setDoc(doc(db, 'psReleases', 'r1'), { items: [PS], releasedAt: new Date(), releasedBy: 'admin', lastActivityId: 'x' });
  });
  await assertFails(getDoc(doc(as('lead'), 'psReleases', 'r1')));
});
test('everything legacy and unknown stays closed', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'registrations', 'a'.repeat(64)), { teamName: 'Legacy' });
  });
  await assertFails(getDoc(doc(as('lead'), 'registrations', 'a'.repeat(64))));
  await assertFails(getDoc(doc(as('admin'), 'registrations', 'a'.repeat(64))));
  await assertFails(setDoc(doc(as('admin'), 'anything', 'x'), { a: 1 }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'publicConfig', 'portal')));
});

test('largest team (Hackathon, 5) stays within rule limits for create and admin edit', async () => {
  await assertSucceeds(createTeamBatch(as('lead'), 'lead', 'big', { size: 5 }, contactData(5)).commit());
  const db = as('admin');
  const b = writeBatch(db);
  const id = adminLog(b, db, 'team.edit', 'team', 'big', 'a9');
  b.update(doc(db, 'teams', 'big'), { teamSize: 4, amount: 2000, roster: ['Lead Person', 'Member One', 'Member Two', 'Member Three'], updatedAt: serverTimestamp(), lastActivityId: id });
  await assertSucceeds(b.commit());
  const c = writeBatch(db);
  const id2 = adminLog(c, db, 'team.edit', 'team', 'big', 'a10');
  c.update(doc(db, 'teams', 'big', 'private', 'contact'), { members: contactData(4).members, lastActivityId: id2 });
  await assertSucceeds(c.commit());
});

// ================= integrity regressions (audit F03–F08). Each former bypass must now fail. =================
const UTR_A = '111111111111', UTR_B = '222222222222';
async function setConfig(fields) {
  await env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), 'publicConfig', 'portal'), fields); });
}
function teamEdit(db, teamId, id, fields, action = 'team.edit') {
  const b = writeBatch(db);
  adminLog(b, db, action, 'team', teamId, id);
  b.update(doc(db, 'teams', teamId), { ...fields, updatedAt: serverTimestamp(), lastActivityId: id });
  return b;
}

// ---------- F03: activity entries are fresh, bound to actor/target/action ----------
test('F03: an old activity entry cannot satisfy a new admin change', async () => {
  await seedTeam('t1', 'lead');
  const db = as('admin');
  await assertSucceeds(teamEdit(db, 't1', 'e1', { name: 'Renamed Once' }).commit());
  await assertSucceeds(teamEdit(db, 't1', 'e2', { name: 'Renamed Twice' }).commit());
  // Point back at e1 (exists already, not created by this request).
  await assertFails(updateDoc(doc(db, 'teams', 't1'), { name: 'Sneaky', updatedAt: serverTimestamp(), lastActivityId: 'e1' }));
  // Fresh entry, but for another target / wrong action.
  const b = writeBatch(db);
  adminLog(b, db, 'team.edit', 'team', 'other-team', 'e3');
  b.update(doc(db, 'teams', 't1'), { name: 'Sneaky', updatedAt: serverTimestamp(), lastActivityId: 'e3' });
  await assertFails(b.commit());
  await assertFails(teamEdit(db, 't1', 'e4', { name: 'Sneaky' }, 'statement.edit').commit());
  // Entries stay append-only.
  await assertFails(setDoc(doc(db, 'activity', 'e1'), { actorUid: 'admin', actorEmail: PEOPLE.admin, action: 'x.y', targetType: 'team', targetId: 't1', summary: '', at: serverTimestamp() }));
});

test('F03: deletions and detaches need a fresh matching entry', async () => {
  await seedTeam('t1', 'lead');
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', 'admin2'), { email: 'admin2@example.edu', grantedBy: 'admin', grantedAt: new Date(), lastActivityId: 'g1' });
    await setDoc(doc(db, 'activity', 'g1'), { actorUid: 'admin', actorEmail: PEOPLE.admin, action: 'admin.grant', targetType: 'admin', targetId: 'admin2', summary: '', at: new Date() });
    await setDoc(doc(db, 'psDrafts', 'HX-09'), { psId: 'HX-09', title: 'Draft', category: 'Cat', description: 'Long enough text', requirements: '', deliverables: '', selected: false, updatedAt: new Date(), updatedBy: 'admin', lastActivityId: 'd1' });
    await setDoc(doc(db, 'utrs', UTR_A), { teamId: 't1', at: new Date() });
    await updateDoc(doc(db, 'teams', 't1'), { status: 'pending_verification', utr: UTR_A, paymentVersion: 1 });
    await updateDoc(doc(db, 'teams', 't1'), { 'links.1': 'mem' });
    await updateDoc(doc(db, 'users', 'mem'), { teamId: 't1' });
  });
  const db = as('admin');
  // Bare deletes / detaches are refused.
  await assertFails(deleteDoc(doc(db, 'admins', 'admin2')));
  await assertFails(deleteDoc(doc(db, 'invites', 't1_1')));
  await assertFails(deleteDoc(doc(db, 'utrs', UTR_A)));
  await assertFails(deleteDoc(doc(db, 'psDrafts', 'HX-09')));
  await assertFails(updateDoc(doc(db, 'users', 'mem'), { teamId: null }));
  // An unrelated fresh entry doesn't help; the revoke entry keyed by this grant does.
  const r0 = writeBatch(db);
  adminLog(r0, db, 'admin.revoke', 'admin', 'admin2', 'some-other-id');
  r0.delete(doc(db, 'admins', 'admin2'));
  await assertFails(r0.commit());
  const r1 = writeBatch(db);
  adminLog(r1, db, 'admin.revoke', 'admin', 'admin2', 'revoke-admin2-g1');
  r1.delete(doc(db, 'admins', 'admin2'));
  await assertSucceeds(r1.commit());
  // Draft deletion with its keyed entry.
  const d = writeBatch(db);
  adminLog(d, db, 'statement.delete', 'statement', 'HX-09', 'del-HX-09-d1');
  d.delete(doc(db, 'psDrafts', 'HX-09'));
  await assertSucceeds(d.commit());
  // UTR release only with an audited correction on that team.
  const c = teamEdit(db, 't1', 'c1', { status: 'needs_correction', correctionNote: 'No payment found.' }, 'payment.correction');
  c.delete(doc(db, 'utrs', UTR_A));
  await assertSucceeds(c.commit());
  // Detach only together with an audited edit that removed that link.
  const u = teamEdit(db, 't1', 'u1', { links: { 0: 'lead' } });
  u.update(doc(db, 'users', 'mem'), { teamId: null });
  await assertSucceeds(u.commit());
});

// ---------- F04: payment pause is enforced ----------
test('F04: no UTR submission or resubmission while payment is paused', async () => {
  await seedTeam('t1', 'lead');
  await seedTeam('t2', 'lead2', { status: 'needs_correction', utr: UTR_A, paymentVersion: 1 });
  await setConfig({ paymentEnabled: false });
  await assertFails(reportUtr(as('lead'), 't1', UTR_B).commit());
  await assertFails(reportUtr(as('lead2'), 't2', '333333333333', 2).commit());
  await assertFails(setDoc(doc(as('lead'), 'utrs', UTR_B), { teamId: 't1', at: serverTimestamp() }));
  await setConfig({ paymentEnabled: true });
  await assertSucceeds(reportUtr(as('lead'), 't1', UTR_B).commit());
  await assertSucceeds(reportUtr(as('lead2'), 't2', '333333333333', 2).commit());
  await assertFails(reportUtr(as('lead2'), 't2', '444444444444', 3).commit()); // already pending
});
test('F04: the payment version must advance by exactly one', async () => {
  await seedTeam('t1', 'lead');
  await assertFails(reportUtr(as('lead'), 't1', UTR_A, 0).commit());
  await assertFails(reportUtr(as('lead'), 't1', UTR_A, 5).commit());
  await assertSucceeds(reportUtr(as('lead'), 't1', UTR_A, 1).commit());
});

// ---------- F05: approval bound to the reviewed UTR, amount and version ----------
test('F05: a stale approval of UTR A cannot confirm resubmitted UTR B', async () => {
  await seedTeam('t1', 'lead');
  await assertSucceeds(reportUtr(as('lead'), 't1', UTR_A, 1).commit());
  const db = as('admin');
  // Another admin requests a correction; the lead resubmits B.
  const c = teamEdit(db, 't1', 'k1', { status: 'needs_correction', correctionNote: 'Mistyped.' }, 'payment.correction');
  c.delete(doc(db, 'utrs', UTR_A));
  await assertSucceeds(c.commit());
  await assertSucceeds(reportUtr(as('lead'), 't1', UTR_B, 2).commit());
  // The first admin's old view (A, v1) is refused, as are mismatched amount/version.
  await assertFails(confirmBatch(db, 't1', 'k2', { utr: UTR_A, version: 1 }).commit());
  await assertFails(confirmBatch(db, 't1', 'k3', { utr: UTR_B, version: 1 }).commit());
  await assertFails(confirmBatch(db, 't1', 'k4', { utr: UTR_B, version: 2, amount: 1000 }).commit());
  // Confirming without naming what was reviewed is refused.
  const bare = writeBatch(db);
  adminLog(bare, db, 'payment.confirm', 'team', 't1', 'k5');
  bare.update(doc(db, 'teams', 't1'), { status: 'confirmed', confirmedAt: serverTimestamp(), updatedAt: serverTimestamp(), lastActivityId: 'k5' });
  await assertFails(bare.commit());
  await assertSucceeds(confirmBatch(db, 't1', 'k6', { utr: UTR_B, version: 2 }).commit());
  // Approval fields can't be rewritten later by an ordinary edit.
  await assertFails(teamEdit(db, 't1', 'k7', { confirmedUtr: UTR_A }).commit());
});

// ---------- F05: release and settings touch only their own fields ----------
test('F05: a release cannot restore stale registration/payment flags; settings cannot move the release', async () => {
  await setConfig({ registrationOpen: false, paymentEnabled: false });
  const db = as('admin');
  const release = (rid, extra = {}) => publishRelease(db, 'admin', rid, [PS], extra);
  await assertFails(release('r1', { registrationOpen: true, paymentEnabled: true })); // old cached flags
  await assertSucceeds(release('r2'));
  const settings = (id, fields) => {
    const b = writeBatch(db);
    adminLog(b, db, 'config.update', 'config', 'portal', id);
    b.update(doc(db, 'publicConfig', 'portal'), { ...fields, lastActivityId: id });
    return b.commit();
  };
  await assertFails(settings('s1', { registrationOpen: true, currentRelease: null, releasedAt: null })); // stale release
  await assertSucceeds(settings('s2', { registrationOpen: true }));
  let cfg;
  await env.withSecurityRulesDisabled(async (ctx) => { cfg = (await getDoc(doc(ctx.firestore(), 'publicConfig', 'portal'))).data(); });
  assert.equal(cfg.currentRelease, 'r2');
  assert.equal(cfg.paymentEnabled, false);
  // Re-pointing to an existing (old) release is not a release.
  const b = writeBatch(db);
  adminLog(b, db, 'statements.release', 'release', 'r2', 'again-log');
  b.update(doc(db, 'publicConfig', 'portal'), { currentRelease: 'r2', releasedAt: serverTimestamp(), lastActivityId: 'again-log' });
  await assertFails(b.commit());
});

// ---------- F07: distinct roster emails, unique displayed references ----------
test('F07: duplicate roster emails are refused on create and admin edit', async () => {
  const dup = contactData(3);
  dup.members[2].email = dup.members[1].email;
  await assertFails(createTeamBatch(as('lead'), 'lead', 't1', {}, dup).commit());
  const leadDup = contactData(3);
  leadDup.members[1].email = PEOPLE.lead;
  await assertFails(createTeamBatch(as('lead'), 'lead', 't1', {}, leadDup).commit());
  await assertSucceeds(createTeamBatch(as('lead'), 'lead', 't1').commit());
  const db = as('admin');
  const c = writeBatch(db);
  adminLog(c, db, 'team.edit', 'team', 't1', 'm1');
  c.update(doc(db, 'teams', 't1', 'private', 'contact'), { members: dup.members, lastActivityId: 'm1' });
  await assertFails(c.commit());
});
test('F07: a team cannot reuse or skip reserving a displayed reference', async () => {
  await assertSucceeds(createTeamBatch(as('lead'), 'lead', 't1').commit());       // reserves CF27-H-AB12CD
  await assertFails(createTeamBatch(as('lead2'), 'lead2', 't2').commit());        // same reference
  const db = as('lead2');
  const b = writeBatch(db);                                                       // no reservation at all
  b.set(doc(db, 'teams', 't2'), { ...teamData('lead2'), reference: 'CF27-H-ZZ99ZZ' });
  b.set(doc(db, 'teams', 't2', 'private', 'contact'), contactData(3, PEOPLE.lead2));
  b.update(doc(db, 'users', 'lead2'), { teamId: 't2' });
  await assertFails(b.commit());
  await assertFails(setDoc(doc(db, 'teamRefs', 'CF27-H-QQ11QQ'), { teamId: 't1' })); // squatting without a team
  const ok = writeBatch(db);                                                      // its own reserved reference
  ok.set(doc(db, 'teams', 't2'), { ...teamData('lead2'), reference: 'CF27-H-ZZ99ZZ' });
  ok.set(doc(db, 'teamRefs', 'CF27-H-ZZ99ZZ'), { teamId: 't2' });
  ok.set(doc(db, 'teams', 't2', 'private', 'contact'), contactData(3, PEOPLE.lead2));
  ok.update(doc(db, 'users', 'lead2'), { teamId: 't2' });
  await assertSucceeds(ok.commit());
});
test('F07: an admin can reserve an issued pre-existing reference once, with a log', async () => {
  await seedTeam('old1', 'lead', { reference: 'CF27-H-OLD111' });
  const db = as('admin');
  await assertFails(setDoc(doc(db, 'teamRefs', 'CF27-H-OLD111'), { teamId: 'old1', lastActivityId: 'nolog' }));
  const b = writeBatch(db);
  adminLog(b, db, 'references.reserve', 'config', 'teamRefs', 'ref1');
  b.set(doc(db, 'teamRefs', 'CF27-H-OLD111'), { teamId: 'old1', lastActivityId: 'ref1' });
  await assertSucceeds(b.commit());
  const wrong = writeBatch(db);
  adminLog(wrong, db, 'references.reserve', 'config', 'teamRefs', 'ref2');
  wrong.set(doc(db, 'teamRefs', 'CF27-H-NOTITS'), { teamId: 'old1', lastActivityId: 'ref2' });
  await assertFails(wrong.commit());
});

// ---------- F08: every released statement is validated ----------
test('F08: every published statement is validated; the largest release (20, max sizes) fits the limits', async () => {
  const db = as('admin');
  const item = (i) => ({ ...PS, psId: `HX-${String(i).padStart(2, '0')}`, description: 'D'.repeat(6000), requirements: 'R'.repeat(4000), deliverables: 'V'.repeat(4000) });
  const stage = (rid, it, id = it.psId) => setDoc(doc(db, 'psReleases', rid, 'items', id), it);
  // Malformed statements can't be staged, whatever their position in the release.
  await assertFails(stage('rA', { ...PS, psId: 'HX-02', title: 'x' }, 'HX-02'));
  await assertFails(stage('rA', { ...PS, psId: 'HX-03', extra: 1 }, 'HX-03'));
  await assertFails(stage('rA', { ...PS, psId: 'HX-04', description: 42 }, 'HX-04'));
  await assertFails(stage('rA', { ...PS, psId: 'HX-05', requirements: 'R'.repeat(4001) }, 'HX-05'));
  await assertFails(stage('rA', PS, 'HX-99'));                                  // id must match
  await assertFails(setDoc(doc(as('lead'), 'psReleases', 'rA', 'items', 'HX-01'), PS));
  // The old single-array form (where only items[0] was checked) is no longer accepted.
  const legacy = writeBatch(db);
  adminLog(legacy, db, 'statements.release', 'release', 'rL', 'rL-log');
  legacy.set(doc(db, 'psReleases', 'rL'), { items: [PS, null], releasedAt: serverTimestamp(), releasedBy: 'admin', lastActivityId: 'rL-log' });
  legacy.update(doc(db, 'publicConfig', 'portal'), { currentRelease: 'rL', releasedAt: serverTimestamp(), lastActivityId: 'rL-log' });
  await assertFails(legacy.commit());
  // 21 statements is over the limit; 20 at maximum field sizes publishes.
  await assertFails(publishRelease(db, 'admin', 'r21', Array.from({ length: 21 }, (_, i) => item(i))));
  await assertSucceeds(publishRelease(db, 'admin', 'r20', Array.from({ length: 20 }, (_, i) => item(i))));
  // Frozen: nothing can be added or changed after publication.
  await assertFails(stage('r20', item(30)));
  await assertFails(setDoc(doc(db, 'psReleases', 'r20', 'items', 'HX-00'), item(0)));
  // A participant reads listed statements only.
  await seedTeam('t1', 'lead');
  await assertSucceeds(getDoc(doc(as('lead'), 'psReleases', 'r20', 'items', 'HX-19')));
  await assertFails(getDoc(doc(as('lead'), 'psReleases', 'r21', 'items', 'HX-00')));  // staged, never published
});

// ---------- limits: largest roster edit in one audited batch ----------
test('largest roster edit (5 → 3, two linked members detached, invites removed) fits rule limits', async () => {
  await assertSucceeds(createTeamBatch(as('lead'), 'lead', 'big', { size: 5 }, contactData(5)).commit());
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [slot, uid] of [['3', 'u3'], ['4', 'u4']]) {
      await setDoc(doc(db, 'users', uid), { email: `${uid}@example.edu`, teamId: 'big', createdAt: new Date() });
      await updateDoc(doc(db, 'teams', 'big'), { [`links.${slot}`]: uid });
    }
    for (const i of [1, 2, 3, 4]) await setDoc(doc(db, 'invites', `big_${i}`), { teamId: 'big', slot: String(i), email: contactData(5).members[i].email, teamName: 'Null Pointer Pack' });
  });
  const db = as('admin');
  const members = contactData(3).members;
  members[1] = { ...members[1], email: 'new.one@example.edu' };
  const b = writeBatch(db);
  adminLog(b, db, 'team.edit.fee', 'team', 'big', 'L1');
  b.update(doc(db, 'teams', 'big'), { name: 'Null Pointer Pack', teamSize: 3, amount: 1500, roster: members.map((m) => m.name), links: { 0: 'lead' }, updatedAt: serverTimestamp(), lastActivityId: 'L1' });
  b.update(doc(db, 'teams', 'big', 'private', 'contact'), { members, lastActivityId: 'L1' });
  b.update(doc(db, 'users', 'u3'), { teamId: null });
  b.update(doc(db, 'users', 'u4'), { teamId: null });
  b.delete(doc(db, 'invites', 'big_3'));
  b.delete(doc(db, 'invites', 'big_4'));
  b.set(doc(db, 'invites', 'big_1'), { teamId: 'big', slot: '1', email: 'new.one@example.edu', teamName: 'Null Pointer Pack' });
  b.set(doc(db, 'invites', 'big_2'), { teamId: 'big', slot: '2', email: members[2].email, teamName: 'Null Pointer Pack' });
  await assertSucceeds(b.commit());
});
