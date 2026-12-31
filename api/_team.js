// Team data model shared by the registration, team and login APIs.
//
// Firestore collections (browsers have no access; only this server reads and writes them):
//   drafts/{leaderUid}          A leader's unfinished registration. Private to the leader and never counted as a team.
//   registrations/{leaderUid}   A team whose payment reference (UTR) was submitted: the registration is complete.
//                               status: pending_verification -> confirmed (onboarded) or rejected (by an organiser).
//   teamMembers/{sha256(email)} One document per person, so a person can be on only one team across both tracks.
//                               status 'held': reserved by a leader at the payment step, until holdUntil (60 minutes).
//                               status 'registered': on a registered team (registrationId).
//   paymentReferences/{sha256(utr)}  Every submitted UTR, so one payment cannot be claimed by two teams.
//   paymentScreenshots/{registrationId}  The team's latest payment screenshot (a JPG of at most 600 KB), for organisers.
//   publicConfig/payment        enabled, qrImageUrl, payeeName. Registration is open only when all are set.
import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { paymentScreenshotMaxBytes } from '../registration/rules.js';
import { emulator } from './_firebase.js';

export const HOLD_MINUTES = 60;
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const shortTrack = (track) => ({ ctf: 'CTF', hackathon: 'Hackathon' })[track] || track;

export const configRef = (db) => db.doc('publicConfig/payment');
export const inviteRef = (db) => db.doc('privateConfig/whatsapp');

export function whatsappInvite(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  return /^https:\/\/chat\.whatsapp\.com\/[a-zA-Z0-9_-]+(?:\?[a-zA-Z0-9_=&%-]+)?$/.test(url) && url.length <= 512 ? url : '';
}

export function inviteFields(snapshot) {
  const whatsappUrl = whatsappInvite(snapshot.data()?.url);
  return whatsappUrl ? { whatsappUrl } : {};
}

export const draftRef = (db, uid) => db.collection('drafts').doc(uid);
export const registrationRef = (db, id) => db.collection('registrations').doc(id);
export const memberRef = (db, email) => db.collection('teamMembers').doc(digest(email.trim().toLowerCase()));
export const utrRef = (db, utr) => db.collection('paymentReferences').doc(digest(utr));
export const screenshotRef = (db, id) => db.collection('paymentScreenshots').doc(id);
// Larger than any screenshot request, smaller than Firestore's 1 MiB document limit.
export const PAYMENT_BODY_LIMIT = 900_000;

// The payment screenshot arrives as a JPG data URL. Returns its bytes, or null when it is missing or not a JPG.
export function screenshotFrom(value) {
  if (typeof value !== 'string' || value.length > PAYMENT_BODY_LIMIT) return null;
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return null;
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length < 100 || bytes.length > paymentScreenshotMaxBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  return bytes;
}

export function screenshotRecord(bytes, utr, email) {
  return { image: bytes, contentType: 'image/jpeg', size: bytes.length, transactionReference: utr, uploadedBy: email, uploadedAt: FieldValue.serverTimestamp() };
}

export const referenceFor = (uid) => `CF27-${digest(uid).slice(0, 16).toUpperCase()}`;

// Only the display fields of the payment settings leave the server.
export function publicPayment(config) {
  const enabled = config?.enabled === true;
  const qrPath = config?.qrImageUrl;
  // Serve public QR images from the event host. The emulator also accepts its built-in test asset.
  const qrImageUrl = typeof qrPath === 'string' && /^\/assets\/[\w.-]+\.(png|webp|jpg|svg)$/i.test(qrPath) &&
    (emulator || qrPath !== '/assets/registration-test-qr.svg') ? qrPath : null;
  // A Console-only update can also point to a URL on Firebase Storage.
  let storageUrl = null;
  if (typeof qrPath === 'string') {
    try {
      const url = new URL(qrPath);
      if (url.origin === 'https://firebasestorage.googleapis.com' && !url.username && !url.password) storageUrl = url.href;
    } catch { /* A relative asset is handled above. */ }
  }
  const payee = typeof config?.payeeName === 'string' ? config.payeeName.trim().slice(0, 100) : '';
  return { open: Boolean(enabled && (qrImageUrl || storageUrl) && payee), qrImageUrl: qrImageUrl || storageUrl, payee, demo: emulator };
}

// Why this email cannot join the leader's team right now: 'registered', 'held', or null when it is free.
export function memberConflict(snapshot, leaderUid, now) {
  if (!snapshot?.exists) return null;
  const member = snapshot.data();
  if (member.status === 'registered') return 'registered';
  if (member.status === 'held' && member.owner !== leaderUid && member.holdUntil?.toMillis() > now) return 'held';
  return null;
}

export function conflictMessage(kind, email, track) {
  return kind === 'registered'
    ? `${email} is already registered in a ${shortTrack(track)} team. Each person can join only one team.`
    : `${email} is being added to another team right now. Ask them, or try again in a while.`;
}
