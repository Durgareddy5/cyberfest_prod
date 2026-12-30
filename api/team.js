// Team page API, served by Vercel at /api/team. Any member of a registered team can use it.
//
//   GET  /api/team                     What this person may see, decided by the team's status:
//        pending   payment submitted, under verification  -> track, status, reference and group invite
//        rejected  payment not verified by an organiser   -> track, reference, reason; a new UTR may be sent while open
//        onboarded verified by an organiser               -> the full team page
//        draft     the leader has an unfinished, unpaid registration
//        none      not on any registered team
//   POST /api/team?operation=resubmit  { transactionReference, paymentScreenshot } after a rejected payment, while registration is open.
import { FieldValue } from 'firebase-admin/firestore';
import { isPaymentUtr, paymentScreenshotError, paymentUtrError } from '../registration/rules.js';
import { database, json, jsonBody, logError, verifiedUser } from './_firebase.js';
import {
  PAYMENT_BODY_LIMIT, configRef, draftRef, inviteFields, inviteRef, memberRef, publicPayment, registrationRef, screenshotFrom, screenshotRecord, screenshotRef, shortTrack, utrRef,
} from './_team.js';

const trackNames = { ctf: 'Capture The Flag', hackathon: 'Hackathon' };
const millis = (value) => value?.toMillis?.() ?? null;

function view(team, user, payment) {
  const base = { track: shortTrack(team.track), reference: team.reference };
  if (team.status === 'confirmed') {
    return {
      state: 'onboarded', ...base, trackName: trackNames[team.track] || team.track, teamName: team.teamName,
      amount: team.amount, utrEnding: String(team.transactionReference || '').slice(-4), verifiedAt: millis(team.verifiedAt),
      members: team.members.map((member, i) => ({ ...member, leader: i === 0, you: member.email === user.email })),
    };
  }
  if (team.status === 'rejected') {
    return {
      state: 'rejected', ...base, reason: team.rejectionReason || '', canResubmit: payment.open,
      // Payment details are shown again so the team can pay or correct the UTR.
      ...(payment.open ? { amount: team.amount, config: payment } : {}),
    };
  }
  return { state: 'pending', ...base };
}

async function current(user) {
  const db = database();
  const [member, draft, config] = await db.getAll(memberRef(db, user.email), draftRef(db, user.uid), configRef(db));
  if (member.exists && member.data().status === 'registered') {
    const team = await registrationRef(db, member.data().registrationId).get();
    if (team.exists) {
      const result = view(team.data(), user, publicPayment(config.data()));
      if (result.state === 'pending' || result.state === 'onboarded') {
        Object.assign(result, inviteFields(await inviteRef(db).get()));
      }
      return [200, result];
    }
  }
  if (draft.exists && publicPayment(config.data()).open) return [200, { state: 'draft' }];
  return [200, { state: 'none' }];
}

async function resubmit(user, body) {
  const utr = body?.transactionReference;
  if (!isPaymentUtr(utr)) return [400, { error: paymentUtrError, fields: { transactionReference: paymentUtrError } }];
  const screenshot = screenshotFrom(body?.paymentScreenshot);
  if (!screenshot) return [400, { error: paymentScreenshotError, fields: { paymentScreenshot: paymentScreenshotError } }];
  const db = database();
  return db.runTransaction(async (tx) => {
    const [member, config, claim, invite] = await tx.getAll(memberRef(db, user.email), configRef(db), utrRef(db, utr), inviteRef(db));
    if (!member.exists || member.data().status !== 'registered') return [404, { error: 'You are not on a registered team.' }];
    const teamRef = registrationRef(db, member.data().registrationId);
    const teamSnap = await tx.get(teamRef);
    if (!teamSnap.exists) return [404, { error: 'You are not on a registered team.' }];
    const team = teamSnap.data();
    if (team.status !== 'rejected') return [409, { error: 'A payment is already on record for your team.' }];
    if (!publicPayment(config.data()).open) return [503, { error: 'Registration is closed. Contact the organisers with your reference.' }];
    if (claim.exists) return [409, { error: 'This UTR is already on record. Check the number, or contact the organisers.', fields: { transactionReference: 'This UTR is already on record.' } }];
    // The rejected UTR was not this team's payment, so another team may still need to claim it.
    if (team.transactionReference) {
      const old = await tx.get(utrRef(db, team.transactionReference));
      if (old.exists && old.data().registrationId === teamRef.id) tx.delete(old.ref);
    }
    tx.create(utrRef(db, utr), { registrationId: teamRef.id });
    tx.set(screenshotRef(db, teamRef.id), screenshotRecord(screenshot, utr, user.email));
    tx.update(teamRef, {
      status: 'pending_verification', transactionReference: utr, rejectionReason: FieldValue.delete(),
      paymentReportedAt: FieldValue.serverTimestamp(),
    });
    return [200, { state: 'pending', track: shortTrack(team.track), reference: team.reference, ...inviteFields(invite) }];
  });
}

async function handle(request) {
  try {
    const user = await verifiedUser(request);
    if (!user) return json(401, { error: 'Your sign-in has expired. Please sign in again.' });
    let result;
    if (request.method === 'GET') {
      result = await current(user);
    } else if (request.method === 'POST' && new URL(request.url).searchParams.get('operation') === 'resubmit') {
      const [body, refused] = await jsonBody(request, PAYMENT_BODY_LIMIT);
      if (refused) return refused;
      result = await resubmit(user, body);
    } else {
      return json(405, { error: 'Method not allowed.' });
    }
    return json(result[0], result[1]);
  } catch (error) {
    logError('team', error);
    return json(503, { error: 'The team page is temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle as POST, handle };
