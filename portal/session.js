import { onAuthStateChanged, reload, signOut, doc, getDoc, setDoc, serverTimestamp } from '/vendor/firebase.js';
import { auth, db, configured } from './firebase.js';

// A hint for the landing page nav only ("Sign in" vs "Dashboard"). It grants nothing: every page
// re-checks auth and role, and Firestore rules enforce access.
const HINT = 'cf27.portal';
export function setHint(role) {
  try { if (role) localStorage.setItem(HINT, role); else localStorage.removeItem(HINT); } catch { /* storage blocked */ }
}

function readHint() {
  try { return localStorage.getItem(HINT); } catch { return null; }
}

// Errors that prove a restored session is dead (account deleted/disabled, refresh token revoked).
// Network failures and Firestore permission errors are not in this list: they never sign anyone out.
const STALE = new Set(['auth/user-not-found', 'auth/user-token-expired', 'auth/invalid-user-token', 'auth/user-disabled']);
export const isStale = (error) => STALE.has(error?.code);

async function dropStale() {
  await signOut(auth).catch(() => {});
  setHint(null);
  return { state: 'signed-out' };
}

function currentUser() {
  return new Promise((resolve) => { const stop = onAuthStateChanged(auth, (user) => { stop(); resolve(user); }); });
}

// Resolve who is here: signed-out, unverified, or ready with a role. Creates the user record on first verified visit.
export async function loadSession() {
  if (!configured) return { state: 'unconfigured' };
  const user = await currentUser();
  if (!user) { setHint(null); return { state: 'signed-out' }; }
  // A persisted session is only trusted after the auth server confirms the account still exists.
  try { await reload(user); } catch (error) { if (isStale(error)) return dropStale(); }
  if (!user.emailVerified) { setHint(null); return { state: 'unverified', user }; }
  try { return await ready(user); } catch (error) { if (isStale(error)) return dropStale(); throw error; }
}

// For the landing page nav: the stored role if this browser's session is still valid, else null.
// An unreachable auth server keeps the hint; only a definitely dead session clears it.
export async function verifyHint() {
  if (!readHint()) return null;
  if (!configured) { setHint(null); return null; }
  const user = await currentUser();
  if (!user) { setHint(null); return null; }
  try { await reload(user); } catch (error) { if (isStale(error)) { await dropStale(); return null; } }
  return readHint();
}

export async function ready(user) {
  // Rules read email_verified from the ID token; refresh it once if it predates verification.
  const token = await user.getIdTokenResult();
  if (!token.claims.email_verified) await user.getIdToken(true);
  const email = user.email.toLowerCase();
  const userRef = doc(db, 'users', user.uid);
  let profile = await getDoc(userRef);
  if (!profile.exists()) {
    await setDoc(userRef, { email, teamId: null, createdAt: serverTimestamp() });
    profile = await getDoc(userRef);
  }
  const admin = await getDoc(doc(db, 'admins', user.uid));
  const role = admin.exists() ? 'admin' : 'participant';
  setHint(role);
  return { state: 'ready', user, email, role, profile: profile.data() };
}

// Only same-site paths are accepted as a return address.
export function safeNext(value, fallback) {
  return typeof value === 'string' && /^\/(?![/\\])[A-Za-z0-9\-/._~%#?=&]*$/.test(value) ? value : fallback;
}

export function home(role, next) {
  const target = safeNext(next, '');
  if (role === 'admin') return target.startsWith('/admin/') ? target : '/admin/';
  return target && !target.startsWith('/admin/') && !target.startsWith('/login/') ? target : '/dashboard/';
}

// For guarded pages: redirect away unless the session is ready (and the right role, if given).
export async function requireSession(role) {
  const session = await loadSession();
  const here = location.pathname + location.search + location.hash;
  if (session.state === 'unconfigured') return session;
  if (session.state !== 'ready') { location.replace('/login/?next=' + encodeURIComponent(here)); return null; }
  if (role && session.role !== role) { location.replace(home(session.role)); return null; }
  return session;
}

// Recovery action for failed portal pages: drop the session and come back here after signing in.
export async function signInAgain() {
  await signOut(auth).catch(() => {});
  setHint(null);
  location.href = '/login/?next=' + encodeURIComponent(location.pathname + location.search + location.hash);
}

// Uid of the account this browser has persisted, read straight from storage. Used after a back/forward-cache
// restore, when a frozen page may have missed the auth change made in another tab.
function persistedUid() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('firebase:authUser:')) return JSON.parse(localStorage.getItem(key) || 'null')?.uid || null;
    }
  } catch { /* storage blocked */ }
  return null;
}

// For the whole life of a protected page: if this account signs out (here or in another tab), or a different
// account signs in, run `wipe` (drop sensitive DOM, caches and dialogs) and go to login. Returns a stop function.
export function watchSession(session, wipe) {
  const uid = session.user.uid;
  let lost = false;
  const lose = () => {
    if (lost) return;
    lost = true;
    stop();
    removeEventListener('pageshow', onShow);
    document.removeEventListener('visibilitychange', onShow);
    try { wipe(); } catch { /* still leave the page */ }
    location.replace('/login/?next=' + encodeURIComponent(location.pathname + location.search + location.hash));
  };
  const onShow = () => { if (document.visibilityState !== 'hidden' && persistedUid() !== uid) lose(); };
  const stop = onAuthStateChanged(auth, (user) => { if (!user || user.uid !== uid) lose(); });
  addEventListener('pageshow', onShow);
  document.addEventListener('visibilitychange', onShow);
  return () => { lost = true; stop(); removeEventListener('pageshow', onShow); document.removeEventListener('visibilitychange', onShow); };
}

export async function logOut() {
  await signOut(auth).catch(() => {});
  setHint(null);
  location.href = '/login/';
}
