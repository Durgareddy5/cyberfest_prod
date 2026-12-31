// Organiser API, served by Vercel at /api/admin. Only accounts in ADMIN_EMAILS may use it.
//
//   GET  ?operation=overview          Registration status and every registered team (drafts are never included).
//   GET  ?operation=screenshot&id=…   A team's payment screenshot, as a JPG data URL.
//   POST ?operation=confirm  { id, status }          Payment verified: the team is onboarded.
//   POST ?operation=reject   { id, status, reason }  Payment not verified, with a reason the team sees.
//   POST ?operation=remove   { id }                  Delete a team; its members become free to join another team.
//   POST ?operation=registration { open }            Open or close registration. Closing also discards drafts.
//   POST ?operation=whatsapp { url }                 Set the registered teams' group invite, or clear it with an empty string.
//   POST ?operation=removeRejected                   After closing: delete every team whose payment is still rejected.
//   Removing a team also frees its Hackathon problem statement place (api/_problems.js), in the same transaction.
//
// Hackathon themes and problem statements (data model in api/_problems.js):
//   GET  ?operation=psOverview        Every theme (draft and published), allocations, confirmed Hackathon teams, activity.
//   POST ?operation=psThemeCreate     { name, description, order, capacity }
//   POST ?operation=psThemeUpdate     { id, version, name, description, order, capacity }   Capacity never below occupancy.
//   POST ?operation=psStatementSave   { id, version, originalId, statement }   Edits the draft only.
//   POST ?operation=psStatementDelete { id, version, psId }                    Refused while teams hold that PS.
//   POST ?operation=psPublish         { id, version }                          Draft -> the version teams read.
//   POST ?operation=psRelease         { id, version, released }                Show or hide the theme for teams.
//   POST ?operation=psSelection       { id, version, selectionOpen, allowChanges }
//   POST ?operation=psThemeDelete     { id, version }
//   POST ?operation=psAssign          { teamId, themeId, psId, reason, current }  Move a team (themeId null clears it).
//   Theme changes carry the version the organiser saw; a changed theme answers 409 instead of being overwritten.
//
// confirm and reject carry the status the organiser saw, so two organisers cannot act on the same team twice.
import { FieldValue } from 'firebase-admin/firestore';
import { adminEmails, database, json, jsonBody, logError, verifiedUser } from './_firebase.js';
import * as problems from './_problems.js';
import { configRef, inviteRef, memberRef, publicPayment, registrationRef, screenshotRef, utrRef, whatsappInvite } from './_team.js';

const millis = (value) => value?.toMillis?.() ?? null;
const statusNames = { pending_verification: 'waiting for verification', confirmed: 'confirmed', rejected: 'rejected' };

function summary(id, team) {
  return {
    id, reference: team.reference, teamName: team.teamName, track: team.track, teamSize: team.teamSize, amount: team.amount,
    status: team.status, utr: team.transactionReference || '', submittedAt: millis(team.paymentReportedAt), createdAt: millis(team.createdAt),
    verifiedAt: millis(team.verifiedAt), verifiedBy: team.verifiedBy || '', rejectedAt: millis(team.rejectedAt), rejectedBy: team.rejectedBy || '',
    rejectionReason: team.rejectionReason || '', members: Array.isArray(team.members) ? team.members : [],
  };
}

function registrationState(config) {
  const payment = publicPayment({ ...config, enabled: true });
  return { open: publicPayment(config).open, ready: payment.open, payee: payment.payee };
}

async function overview() {
  const db = database();
  const [config, teams, invite] = await Promise.all([configRef(db).get(), db.collection('registrations').get(), inviteRef(db).get()]);
  return [200, {
    registration: registrationState(config.data()),
    teams: teams.docs.map((doc) => summary(doc.id, doc.data())),
    whatsappUrl: whatsappInvite(invite.data()?.url),
  }];
}

async function setWhatsApp(body) {
  const url = whatsappInvite(body?.url);
  if (!url && body?.url !== '') {
    return [400, { error: 'Enter a WhatsApp group invite starting with https://chat.whatsapp.com/ or clear the field.' }];
  }
  await inviteRef(database()).set({ url });
  return [200, { whatsappUrl: url }];
}

async function screenshot(id) {
  if (typeof id !== 'string' || !id || id.length > 128 || id.includes('/')) return [400, { error: 'Choose a team.' }];
  const snap = await screenshotRef(database(), id).get();
  if (!snap.exists) return [404, { error: 'This team has no payment screenshot.' }];
  const data = snap.data();
  return [200, {
    image: `data:image/jpeg;base64,${Buffer.from(data.image).toString('base64')}`, size: data.size,
    transactionReference: data.transactionReference || '', uploadedBy: data.uploadedBy || '', uploadedAt: millis(data.uploadedAt),
  }];
}

// Reads the team for confirm/reject and refuses when someone else changed it since the organiser looked.
async function current(tx, db, body) {
  const id = body?.id;
  if (typeof id !== 'string' || !id || id.length > 128 || id.includes('/')) return [null, [400, { error: 'Choose a team.' }]];
  const snap = await tx.get(registrationRef(db, id));
  if (!snap.exists) return [null, [404, { error: 'This team was removed. Refresh the list.', state: 'removed' }]];
  const team = snap.data();
  if (team.status !== body.status) {
    const by = team.status === 'confirmed' ? team.verifiedBy : team.status === 'rejected' ? team.rejectedBy : '';
    const changed = `This team was ${statusNames[team.status] || team.status}${by ? ` by ${by}` : ''} meanwhile.`;
    return [null, [409, { error: `${changed} Check its details again.`, team: summary(id, team) }]];
  }
  return [snap, null];
}

// After confirm or reject, send back the team as it now stands.
async function updated(db, id, result) {
  if (result[0] !== 200) return result;
  const snap = await registrationRef(db, id).get();
  return [200, { team: summary(id, snap.data()) }];
}

async function confirm(user, body) {
  const db = database();
  return updated(db, body?.id, await db.runTransaction(async (tx) => {
    const [snap, refused] = await current(tx, db, body);
    if (refused) return refused;
    // A rejected payment may still turn out to be genuine (for example a late bank statement).
    if (!['pending_verification', 'rejected'].includes(snap.data().status)) return [409, { error: 'This payment is already confirmed.' }];
    tx.update(snap.ref, {
      status: 'confirmed', verifiedAt: FieldValue.serverTimestamp(), verifiedBy: user.email,
      rejectionReason: FieldValue.delete(), rejectedAt: FieldValue.delete(), rejectedBy: FieldValue.delete(),
    });
    return [200, { done: true }];
  }));
}

async function reject(user, body) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim().replace(/\s+/g, ' ') : '';
  if (reason.length < 3 || reason.length > 300) {
    const error = 'Write a reason of 3–300 characters. The team will see it.';
    return [400, { error, fields: { reason: error } }];
  }
  const db = database();
  return updated(db, body?.id, await db.runTransaction(async (tx) => {
    const [snap, refused] = await current(tx, db, body);
    if (refused) return refused;
    if (snap.data().status !== 'pending_verification') return [409, { error: 'Only a payment waiting for verification can be rejected.' }];
    tx.update(snap.ref, { status: 'rejected', rejectionReason: reason, rejectedAt: FieldValue.serverTimestamp(), rejectedBy: user.email });
    return [200, { done: true }];
  }));
}

// Deletes a team, its UTR claim, its screenshot and its members' records. No record of the removed team is kept.
async function removeTeam(db, id, onlyStatus, actor) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(registrationRef(db, id));
    if (!snap.exists) return false;
    const team = snap.data();
    if (onlyStatus && team.status !== onlyStatus) return false;
    const emails = Array.isArray(team.memberEmails) ? team.memberEmails : [];
    const reads = [...emails.map((email) => memberRef(db, email))];
    if (team.transactionReference) reads.push(utrRef(db, team.transactionReference));
    const snaps = reads.length ? await tx.getAll(...reads) : [];
    // A Hackathon team's problem statement place goes back to its theme, so no place is left stranded.
    const allocation = await problems.readAllocation(tx, db, id);
    problems.release(tx, db, allocation, { actor, teamId: id, teamName: team.teamName, action: 'team-removed', reason: 'Team removed by an organiser' });
    for (const doc of snaps) if (doc.exists && doc.data().registrationId === id) tx.delete(doc.ref);
    tx.delete(screenshotRef(db, id));
    tx.delete(snap.ref);
    return true;
  });
}

async function remove(user, body) {
  const id = body?.id;
  if (typeof id !== 'string' || !id || id.length > 128 || id.includes('/')) return [400, { error: 'Choose a team.' }];
  const removed = await removeTeam(database(), id, null, user.email);
  return removed ? [200, { removed: 1 }] : [404, { error: 'This team was already removed. Refresh the list.', state: 'removed' }];
}

async function deleteAll(db, snaps) {
  for (let i = 0; i < snaps.length; i += 400) {
    const batch = db.batch();
    for (const doc of snaps.slice(i, i + 400)) batch.delete(doc.ref);
    await batch.commit();
  }
}

async function setRegistration(body) {
  if (typeof body?.open !== 'boolean') return [400, { error: 'Choose open or closed.' }];
  const db = database();
  const ref = configRef(db);
  const config = (await ref.get()).data() || {};
  if (body.open && !registrationState(config).ready) {
    return [409, { error: 'Registration cannot open yet: set qrImageUrl and payeeName in publicConfig/payment first.' }];
  }
  await ref.set({ enabled: body.open }, { merge: true });
  let discarded = 0;
  if (!body.open) {
    // Unpaid drafts never count and are thrown away at closing, with the member reservations they held.
    const [drafts, holds] = await Promise.all([db.collection('drafts').get(), db.collection('teamMembers').where('status', '==', 'held').get()]);
    await deleteAll(db, [...drafts.docs, ...holds.docs]);
    discarded = drafts.size;
  }
  return [200, { registration: registrationState({ ...config, enabled: body.open }), discarded }];
}

async function removeRejected(user) {
  const db = database();
  if (publicPayment((await configRef(db).get()).data()).open) {
    return [409, { error: 'Close registration first. While it is open, rejected teams can still send a corrected payment.' }];
  }
  const rejected = await db.collection('registrations').where('status', '==', 'rejected').get();
  let removed = 0;
  for (const doc of rejected.docs) if (await removeTeam(db, doc.id, 'rejected', user.email)) removed++;
  return [200, { removed }];
}

async function handle(request) {
  try {
    const user = await verifiedUser(request);
    if (!user) return json(401, { error: 'Your sign-in has expired. Please sign in again.' });
    if (!adminEmails().has(user.email)) return json(403, { error: 'This page is for organisers only.', state: 'forbidden' });
    const url = new URL(request.url);
    const operation = url.searchParams.get('operation');
    let result;
    if (request.method === 'GET') {
      if (operation === 'overview') result = await overview();
      else if (operation === 'screenshot') result = await screenshot(url.searchParams.get('id'));
      else if (operation === 'psOverview') result = await problems.adminOverview(database());
      else return json(404, { error: 'Unknown organiser action.' });
    } else if (request.method === 'POST') {
      const [body, refused] = await jsonBody(request, 60000);
      if (refused) return refused;
      switch (operation) {
        case 'confirm': result = await confirm(user, body); break;
        case 'reject': result = await reject(user, body); break;
        case 'remove': result = await remove(user, body); break;
        case 'registration': result = await setRegistration(body); break;
        case 'whatsapp': result = await setWhatsApp(body); break;
        case 'removeRejected': result = await removeRejected(user); break;
        case 'psThemeCreate': result = await problems.createTheme(database(), user, body); break;
        case 'psThemeUpdate': result = await problems.updateTheme(database(), user, body); break;
        case 'psStatementSave': result = await problems.saveStatement(database(), user, body); break;
        case 'psStatementDelete': result = await problems.deleteStatement(database(), user, body); break;
        case 'psPublish': result = await problems.publish(database(), user, body); break;
        case 'psRelease': result = await problems.setRelease(database(), user, body); break;
        case 'psSelection': result = await problems.setSelection(database(), user, body); break;
        case 'psThemeDelete': result = await problems.deleteTheme(database(), user, body); break;
        case 'psAssign': result = await problems.assign(database(), user, body); break;
        default: return json(404, { error: 'Unknown organiser action.' });
      }
    } else {
      return json(405, { error: 'Method not allowed.' });
    }
    return json(result[0], result[1]);
  } catch (error) {
    logError('admin', error);
    return json(503, { error: 'The organiser service is temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle as POST, handle };
