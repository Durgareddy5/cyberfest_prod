// Registration API, served by Vercel at /api/registration and by tools/serve.mjs locally.
// The team leader signs in with Google first. A team counts only once its payment reference (UTR) is submitted.
//
//   GET  ?operation=config   Public payment settings (is registration open, QR, payee).
//   GET  ?operation=start    Where this leader stands: registered, draft (unpaid), new, or closed.
//   POST ?operation=hold     Save the team as a draft and reserve its members for 60 minutes (the payment step).
//   POST ?operation=pay      Submit the UTR and payment screenshot: the draft becomes a registered team, pending verification.
//   POST ?operation=discard  Cancel the draft and release its members.
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { feePerMember, isPaymentUtr, paymentScreenshotError, paymentUtrError, validateRegistration } from '../registration/rules.js';
import { database, json, jsonBody, logError, verifiedUser } from './_firebase.js';
import {
  HOLD_MINUTES, PAYMENT_BODY_LIMIT, configRef, conflictMessage, draftRef, inviteFields, inviteRef, memberConflict, memberRef, publicPayment,
  referenceFor, registrationRef, screenshotFrom, screenshotRecord, screenshotRef, shortTrack, utrRef,
} from './_team.js';

const closedError = 'Registration is closed.';

function publicDraft(draft) {
  return {
    track: draft.track, teamName: draft.teamName, teamSize: draft.teamSize, members: draft.members,
    amount: draft.amount, holdUntil: draft.holdUntil?.toMillis() ?? 0,
  };
}

// The leader is always member 1, with the Google account they signed in with.
function withLeader(body, user) {
  const members = Array.isArray(body?.members) ? body.members.slice(0, 5) : [];
  if (members.length) members[0] = { ...members[0], email: user.email };
  return { ...body, members };
}

// Releases the leader's draft and any reservations it still holds. Call inside a transaction, after all reads.
function releaseDraft(tx, db, uid, draftSnap, memberSnaps) {
  for (const snap of memberSnaps) {
    if (snap.exists && snap.data().status === 'held' && snap.data().owner === uid) tx.delete(snap.ref);
  }
  if (draftSnap.exists) tx.delete(draftSnap.ref);
}

async function start(user) {
  const db = database();
  const [member, draft, config] = await db.getAll(memberRef(db, user.email), draftRef(db, user.uid), configRef(db));
  if (member.exists && member.data().status === 'registered') {
    return [200, { state: 'registered', track: shortTrack(member.data().track) }];
  }
  const payment = publicPayment(config.data());
  if (!payment.open) {
    // Unpaid drafts never count; once registration closes they are discarded.
    if (draft.exists) await discard(user);
    return [200, { state: 'closed' }];
  }
  if (draft.exists) return [200, { state: 'draft', config: payment, draft: publicDraft(draft.data()) }];
  return [200, { state: 'new', config: payment }];
}

async function hold(user, body) {
  const { errors, value } = validateRegistration(withLeader(body, user));
  if (Object.keys(errors).length) return [400, { error: 'Check your team details.', fields: errors }];
  const db = database();
  const emails = value.members.map((member) => member.email);
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const [config, draftSnap] = await tx.getAll(configRef(db), draftRef(db, user.uid));
    if (!publicPayment(config.data()).open) return [503, { error: closedError, state: 'closed' }];
    const previous = draftSnap.exists ? draftSnap.data().memberEmails || [] : [];
    const all = [...new Set([...emails, ...previous])];
    const snaps = await tx.getAll(...all.map((email) => memberRef(db, email)));
    const byEmail = new Map(all.map((email, i) => [email, snaps[i]]));

    const leader = byEmail.get(user.email);
    if (leader.exists && leader.data().status === 'registered') {
      return [409, { error: `You are already registered in a ${shortTrack(leader.data().track)} team.`, state: 'registered' }];
    }
    const fields = {};
    emails.forEach((email, i) => {
      const snap = byEmail.get(email);
      const kind = memberConflict(snap, user.uid, now);
      if (kind) fields[`member-${i}-email`] = conflictMessage(kind, email, snap.data().track);
    });
    if (Object.keys(fields).length) return [409, { error: 'Some members cannot join this team.', fields }];

    // Release people the leader removed since the last attempt, then reserve the current team.
    for (const email of previous) {
      const snap = byEmail.get(email);
      if (!emails.includes(email) && snap.exists && snap.data().status === 'held' && snap.data().owner === user.uid) tx.delete(snap.ref);
    }
    const holdUntil = Timestamp.fromMillis(now + HOLD_MINUTES * 60_000);
    for (const email of emails) tx.set(memberRef(db, email), { status: 'held', owner: user.uid, track: value.track, holdUntil });
    const amount = value.teamSize * feePerMember;
    tx.set(draftRef(db, user.uid), {
      ...value, memberEmails: emails, leaderUid: user.uid, amount, holdUntil,
      createdAt: draftSnap.exists ? draftSnap.data().createdAt : FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    return [200, { amount, holdUntil: holdUntil.toMillis() }];
  });
}

async function pay(user, body) {
  const utr = body?.transactionReference;
  if (!isPaymentUtr(utr)) return [400, { error: paymentUtrError, fields: { transactionReference: paymentUtrError } }];
  const screenshot = screenshotFrom(body?.paymentScreenshot);
  if (!screenshot) return [400, { error: paymentScreenshotError, fields: { paymentScreenshot: paymentScreenshotError } }];
  const db = database();
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const [config, draftSnap, claim, invite] = await tx.getAll(configRef(db), draftRef(db, user.uid), utrRef(db, utr), inviteRef(db));
    if (!publicPayment(config.data()).open) return [503, { error: `${closedError} Payments are no longer accepted.`, state: 'closed' }];
    if (!draftSnap.exists) return [404, { error: 'No registration in progress. Start again.', state: 'new' }];
    const draft = draftSnap.data();
    // Re-check the saved details, in case the validation rules changed since the draft was saved.
    const { errors, value } = validateRegistration({ track: draft.track, teamName: draft.teamName, teamSize: draft.teamSize, members: draft.members });
    if (Object.keys(errors).length) return [400, { error: 'Your saved team details need a correction before payment. Fix the highlighted fields, then continue.', fields: errors }];
    const emails = value.members.map((member) => member.email);
    const snaps = await tx.getAll(...emails.map((email) => memberRef(db, email)));

    if (snaps[0].exists && snaps[0].data().status === 'registered') {
      return [409, { error: `You are already registered in a ${shortTrack(snaps[0].data().track)} team.`, state: 'registered' }];
    }
    // The 60-minute reservation may have run out. That only matters if someone else took a member meanwhile.
    const fields = {};
    emails.forEach((email, i) => {
      const kind = memberConflict(snaps[i], user.uid, now);
      if (kind) fields[`member-${i}-email`] = conflictMessage(kind, email, snaps[i].data().track);
    });
    if (Object.keys(fields).length) {
      return [409, { error: 'A member joined another team before your payment was submitted. Go back, change your team, and try again.', fields }];
    }
    if (claim.exists) return [409, { error: 'This UTR is already on record. Check the number, or contact the organisers.', fields: { transactionReference: 'This UTR is already on record.' } }];

    const reference = referenceFor(user.uid);
    tx.create(registrationRef(db, user.uid), {
      ...value, memberEmails: emails, leaderUid: user.uid, reference, amount: value.teamSize * feePerMember,
      status: 'pending_verification', transactionReference: utr,
      createdAt: FieldValue.serverTimestamp(), paymentReportedAt: FieldValue.serverTimestamp(),
    });
    for (const email of emails) tx.set(memberRef(db, email), { status: 'registered', owner: user.uid, registrationId: user.uid, track: value.track });
    tx.create(utrRef(db, utr), { registrationId: user.uid });
    tx.set(screenshotRef(db, user.uid), screenshotRecord(screenshot, utr, user.email));
    tx.delete(draftSnap.ref);
    return [201, { reference, track: shortTrack(value.track), ...inviteFields(invite) }];
  });
}

async function discard(user) {
  const db = database();
  return db.runTransaction(async (tx) => {
    const draftSnap = await tx.get(draftRef(db, user.uid));
    const emails = draftSnap.exists ? draftSnap.data().memberEmails || [] : [];
    const snaps = emails.length ? await tx.getAll(...emails.map((email) => memberRef(db, email))) : [];
    releaseDraft(tx, db, user.uid, draftSnap, snaps);
    return [200, { state: 'new' }];
  });
}

async function handle(request) {
  try {
    const operation = new URL(request.url).searchParams.get('operation');
    if (request.method === 'GET' && operation === 'config') {
      const db = database();
      return json(200, publicPayment((await configRef(db).get()).data()));
    }
    const user = await verifiedUser(request);
    if (!user) return json(401, { error: 'Your sign-in has expired. Please sign in again.' });
    let result;
    if (request.method === 'GET' && operation === 'start') {
      result = await start(user);
    } else if (request.method === 'POST') {
      const [body, refused] = await jsonBody(request, operation === 'pay' ? PAYMENT_BODY_LIMIT : undefined);
      if (refused) return refused;
      switch (operation) {
        case 'hold': result = await hold(user, body); break;
        case 'pay': result = await pay(user, body); break;
        case 'discard': result = await discard(user); break;
        default: return json(404, { error: 'Unknown registration action.' });
      }
    } else {
      return json(405, { error: 'Method not allowed.' });
    }
    return json(result[0], result[1]);
  } catch (error) {
    logError('registration', error);
    return json(503, { error: 'Registration service is temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle as POST, handle };
