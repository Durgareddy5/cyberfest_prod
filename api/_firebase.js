// Shared Firebase Admin setup for the API. Files starting with "_" are not deployed as their own Vercel Functions.
//
// Credentials:
// - Production: FIREBASE_SERVICE_ACCOUNT holds the full service account key JSON (a Vercel environment variable).
// - Or: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY, three fields copied from that key.
// - Local, against the live project: FIREBASE_SERVICE_ACCOUNT_FILE may instead give the key file's path (see .env.local).
// - Automated API tests (tools/test-api.mjs): FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST point at
//   the Firebase emulators and no key is needed.
import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

function serviceAccount() {
  // Option 1: the key's three fields as separate variables (convenient in .env.local).
  const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: privateKey } = process.env;
  if (projectId && clientEmail && privateKey) {
    // Accept the key with real line breaks or with literal "\n" as copied from the JSON file.
    return { project_id: projectId.trim(), client_email: clientEmail.trim(), private_key: privateKey.replace(/\\n/g, '\n') };
  }
  // Option 2: the whole key JSON in FIREBASE_SERVICE_ACCOUNT, or its path in FIREBASE_SERVICE_ACCOUNT_FILE.
  let key = null;
  try {
    const text = process.env.FIREBASE_SERVICE_ACCOUNT ||
      (process.env.FIREBASE_SERVICE_ACCOUNT_FILE ? readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_FILE, 'utf8') : '');
    key = JSON.parse(text);
  } catch { /* Reported below without echoing the value. */ }
  if (!key?.project_id || !key?.private_key || !key?.client_email) {
    throw Object.assign(new Error('FIREBASE_SERVICE_ACCOUNT is missing or is not a service account key JSON.'), { config: true });
  }
  return key;
}

let app;
function firebaseApp() {
  if (!app) {
    // Emulator mode must never reach a real project: demo-* project IDs exist only in the emulators,
    // and without the Auth emulator, sign-in tokens would be checked against live Google keys.
    if (emulator && (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !/^demo-/.test(process.env.GCLOUD_PROJECT || 'demo-cyberfest-2027'))) {
      throw Object.assign(new Error('Emulator mode needs FIREBASE_AUTH_EMULATOR_HOST and a demo-* project.'), { config: true });
    }
    app = getApps()[0] ?? initializeApp(emulator
      ? { projectId: process.env.GCLOUD_PROJECT || 'demo-cyberfest-2027' }
      : { credential: cert(serviceAccount()) });
  }
  return app;
}

let db;
export function database() {
  if (!db) {
    db = getFirestore(firebaseApp());
    // REST starts faster than gRPC in short-lived serverless instances.
    if (!emulator) db.settings({ preferRest: true });
  }
  return db;
}

export const auth = () => getAuth(firebaseApp());

// Organiser accounts come from the ADMIN_EMAILS environment variable: comma-separated, case-insensitive.
export function adminEmails() {
  return new Set((process.env.ADMIN_EMAILS || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));
}

export const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

// The signed-in person, from the Firebase ID token the browser sends after Google sign-in.
// Returns null for a missing, expired or forged token. The server never trusts the browser about who someone is.
export async function verifiedUser(request) {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  try {
    const decoded = await auth().verifyIdToken(token);
    // Google accounts are always verified; anything else is refused.
    if (!decoded.email || decoded.email_verified !== true) return null;
    return { uid: decoded.uid, email: decoded.email.toLowerCase(), name: typeof decoded.name === 'string' ? decoded.name.slice(0, 120) : '' };
  } catch (error) {
    if (error?.config) throw error;
    return null;
  }
}

// Reads a small JSON request body. Returns [body] or [null, Response] when the request is unusable.
export async function jsonBody(request, limit = 20000) {
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return [null, json(415, { error: 'Use JSON.' })];
  const text = await request.text();
  if (text.length > limit) return [null, json(413, { error: 'Request too large.' })];
  try { return [text ? JSON.parse(text) : {}]; } catch { return [null, json(400, { error: 'Use JSON.' })]; }
}

// Log only the error type, never participant data, tokens or payment references.
export function logError(scope, error) {
  console.error(scope + ':', error?.config ? error.message : (error?.code ?? error?.name ?? 'error'));
}
