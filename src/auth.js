// Google sign-in for CyberFest pages. Bundled by tools/build-auth.mjs into login/auth.js,
// so the browser loads Firebase from this site rather than a third-party CDN.
import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';

// Public web-app config. It identifies the Firebase project and grants no data access:
// Firestore denies all browser access, and the API checks every request on the server.
const firebaseConfig = {
  apiKey: 'AIzaSyBu3WNEkCLX-ep1Hy1fpc7v2DvF6nONx-M',
  authDomain: 'cyberfest-e8445.firebaseapp.com',
  projectId: 'cyberfest-e8445',
  storageBucket: 'cyberfest-e8445.firebasestorage.app',
  messagingSenderId: '63646754140',
  appId: '1:63646754140:web:0fd67be383f82aa8a90d99',
};

const auth = getAuth(initializeApp(firebaseConfig));

export function signIn() {
  const provider = new GoogleAuthProvider();
  // Always offer the account chooser, so people on shared computers pick the right account.
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

export const signOut = () => firebaseSignOut(auth);

// Calls back once with the current user (or null) and again on every sign-in or sign-out.
export const onUser = (callback) => onAuthStateChanged(auth, callback);

// Same-origin API call carrying the signed-in user's ID token.
export async function api(path, options = {}) {
  const token = await auth.currentUser?.getIdToken();
  const response = await fetch(path, {
    ...options,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(12000),
    headers: { ...options.headers, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  });
  const data = await response.json().catch(() => ({}));
  // fields: per-field messages to show next to inputs; state: where the server says the person now stands.
  // A reply without a message (for example the host's own error page) means the server itself is not working.
  const fallback = response.status >= 500 ? `The server is not responding right now (error ${response.status}). Please try again in a few minutes.` : 'Something went wrong. Please try again.';
  if (!response.ok) throw Object.assign(new Error(data.error || fallback), { status: response.status, fields: data.fields, state: data.state });
  return data;
}

// POST a JSON body with the signed-in user's token.
export const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
