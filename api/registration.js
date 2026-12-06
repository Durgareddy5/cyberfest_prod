// Registration API, served by Vercel at /api/registration and by tools/serve.mjs locally.
// Firestore is reached with the Admin SDK, so the deny-all rules in firestore.rules still apply to browsers.
import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { feePerMember, isPaymentUtr, paymentUtrError, validateRegistration } from '../registration/rules.js';
import { database, emulator, json, logError } from './_firebase.js';

const digest = (value) => createHash('sha256').update(value).digest('hex');
// Lets /api/me find every team a signed-in member belongs to.
const memberEmails = (value) => value.members.map((member) => member.email);

function publicPayment(config) {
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

function receipt(doc) {
  return { reference: doc.reference, amount: doc.amount, status: doc.status };
}

async function register(key, body) {
  const { errors, value } = validateRegistration(body);
  if (Object.keys(errors).length) return [400, { error: 'Check your team details.', fields: errors }];
  const id = digest(key);
  const record = database().collection('registrations').doc(id);
  const config = database().doc('publicConfig/payment');
  const fingerprint = digest(JSON.stringify(value));
  return database().runTransaction(async (tx) => {
    const existing = await tx.get(record);
    const open = publicPayment((await tx.get(config)).data()).open;
    if (existing.exists) {
      const current = existing.data();
      // Safe retry: the same submission returns the same receipt.
      if (current.fingerprint === fingerprint) return [200, receipt(current)];
      // A team that edits its details after a timed-out attempt may update them until it reports a payment.
      if (current.status !== 'awaiting_payment') return [409, { error: 'This registration already has a payment on record. Contact the organisers to change it.' }];
      if (!open) return [503, { error: 'Registration is not open yet.' }];
      const amount = value.teamSize * feePerMember;
      tx.update(record, { ...value, memberEmails: memberEmails(value), fingerprint, amount, updatedAt: FieldValue.serverTimestamp() });
      return [200, receipt({ ...current, amount })];
    }
    if (!open) return [503, { error: 'Registration is not open yet.' }];
    const registration = {
      ...value, memberEmails: memberEmails(value), fingerprint, reference: `CF27-${id.slice(0, 16).toUpperCase()}`,
      amount: value.teamSize * feePerMember, status: 'awaiting_payment', createdAt: FieldValue.serverTimestamp(),
    };
    tx.create(record, registration);
    return [201, receipt(registration)];
  });
}

async function status(key) {
  const existing = await database().collection('registrations').doc(digest(key)).get();
  return existing.exists ? [200, receipt(existing.data())] : [404, { error: 'Registration not found.' }];
}

async function recordPayment(key, body) {
  const reference = body?.transactionReference;
  if (!isPaymentUtr(reference)) return [400, { error: paymentUtrError }];
  const record = database().collection('registrations').doc(digest(key));
  const claim = database().collection('paymentReferences').doc(digest(reference));
  return database().runTransaction(async (tx) => {
    const existing = await tx.get(record);
    if (!existing.exists) return [404, { error: 'Registration not found.' }];
    const registration = existing.data();
    if (registration.transactionReference === reference) return [200, receipt(registration)];
    if (registration.status !== 'awaiting_payment') return [409, { error: 'A payment reference is already on record. Contact the organisers to correct it.' }];
    if ((await tx.get(claim)).exists) return [409, { error: 'This reference is already on record. Contact the organisers if you need help.' }];
    tx.create(claim, { registrationId: record.id });
    tx.update(record, { transactionReference: reference, status: 'pending_verification', paymentReportedAt: FieldValue.serverTimestamp() });
    return [200, receipt({ ...registration, status: 'pending_verification' })];
  });
}

async function handle(request) {
  try {
    const operation = new URL(request.url).searchParams.get('operation');
    if (request.method === 'GET' && operation === 'config') {
      return json(200, publicPayment((await database().doc('publicConfig/payment').get()).data()));
    }
    if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json(415, { error: 'Use JSON.' });
    const text = await request.text();
    if (text.length > 20000) return json(413, { error: 'Request too large.' });
    const key = request.headers.get('x-registration-key');
    if (!/^[a-f0-9]{64}$/.test(key || '')) return json(400, { error: 'Invalid registration key.' });
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch { return json(400, { error: 'Use JSON.' }); }
    let result;
    switch (operation) {
      case 'create': result = await register(key, body ?? {}); break;
      case 'payment': result = await recordPayment(key, body); break;
      case 'status': result = await status(key); break;
      default: return json(404, { error: 'Unknown registration action.' });
    }
    return json(result[0], result[1]);
  } catch (error) {
    logError('registration', error);
    return json(503, { error: 'Registration service is temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle as POST, handle };
