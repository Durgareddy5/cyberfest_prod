import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, reload, signOut,
} from '/vendor/firebase.js';
import { auth } from '/portal/firebase.js';
import { loadSession, ready, home, safeNext, setHint } from '/portal/session.js';
import { bird, busy, friendly, notice, unconfigured } from '/portal/ui.js';

const main = document.getElementById('door');
const next = safeNext(new URLSearchParams(location.search).get('next'), '');
const $ = (id) => document.getElementById(id);
const views = { auth: $('view-auth'), forgot: $('view-forgot'), verify: $('view-verify') };
let mode = 'signin';
let pendingUser = null;

for (const slot of document.querySelectorAll('.bird-slot')) slot.replaceWith(bird(slot.dataset.wing, { tone: 'line' }));

function show(name, focus = true) {
  for (const [key, view] of Object.entries(views)) view.hidden = key !== name;
  document.body.dataset.state = 'ready';
  $('loading')?.remove();
  main.hidden = false;
  if (focus) views[name].querySelector('h1').setAttribute('tabindex', '-1'), views[name].querySelector('h1').focus();
}

function setMode(next) {
  mode = next;
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  for (const el of document.querySelectorAll('[data-show]')) el.hidden = el.dataset.show !== mode;
  $('password').autocomplete = mode === 'create' ? 'new-password' : 'current-password';
  $('auth-submit').textContent = mode === 'create' ? 'Create account' : 'Sign in';
  notice($('auth-notice'), '');
}

async function enter(user) {
  const session = await ready(user);
  location.replace(home(session.role, next));
}

function showVerify(user) {
  pendingUser = user;
  $('verify-email').textContent = user.email;
  show('verify');
}

const continueUrl = () => location.origin + '/login/' + (next ? '?next=' + encodeURIComponent(next) : '');

$('auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('email').value.trim().toLowerCase();
  const password = $('password').value;
  const box = $('auth-notice');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { notice(box, 'Enter a valid email address.'); $('email').focus(); return; }
  if (password.length < (mode === 'create' ? 8 : 1)) {
    notice(box, mode === 'create' ? 'Use at least 8 characters for your password.' : 'Enter your password.');
    $('password').focus();
    return;
  }
  notice(box, '');
  await busy($('auth-submit'), mode === 'create' ? 'Creating account…' : 'Signing in…', async () => {
    try {
      if (mode === 'create') {
        const { user } = await createUserWithEmailAndPassword(auth, email, password);
        await sendEmailVerification(user, { url: continueUrl() }).catch(() => {});
        showVerify(user);
      } else {
        const { user } = await signInWithEmailAndPassword(auth, email, password);
        if (!user.emailVerified) showVerify(user); else await enter(user);
      }
    } catch (error) {
      notice(box, friendly(error));
    }
  });
});

for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));

$('to-forgot').addEventListener('click', () => {
  $('forgot-email').value = $('email').value.trim();
  notice($('forgot-notice'), '');
  show('forgot');
});
document.querySelector('[data-back]').addEventListener('click', () => show('auth'));

$('forgot-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('forgot-email').value.trim().toLowerCase();
  const box = $('forgot-notice');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { notice(box, 'Enter a valid email address.'); return; }
  await busy($('forgot-submit'), 'Sending…', async () => {
    try {
      await sendPasswordResetEmail(auth, email, { url: continueUrl() });
      notice(box, 'If an account exists for that email, a reset link is on its way.', 'ok');
    } catch (error) {
      // Don't reveal whether an account exists.
      if (error?.code === 'auth/user-not-found') notice(box, 'If an account exists for that email, a reset link is on its way.', 'ok');
      else notice(box, friendly(error));
    }
  });
});

$('verify-done').addEventListener('click', () => busy($('verify-done'), 'Checking…', async () => {
  try {
    await reload(pendingUser);
    if (!pendingUser.emailVerified) { notice($('verify-notice'), 'Not confirmed yet. Open the link in the email, then try again.', 'info'); return; }
    await pendingUser.getIdToken(true);
    await enter(pendingUser);
  } catch (error) { notice($('verify-notice'), friendly(error)); }
}));
$('verify-resend').addEventListener('click', async () => {
  try {
    await sendEmailVerification(pendingUser, { url: continueUrl() });
    notice($('verify-notice'), 'Sent. It can take a minute to arrive.', 'ok');
  } catch (error) { notice($('verify-notice'), friendly(error)); }
});
$('verify-out').addEventListener('click', async () => {
  await signOut(auth).catch(() => {});
  setHint(null);
  pendingUser = null;
  setMode('signin');
  show('auth');
});

// Start: route signed-in users straight to their side; otherwise show the form.
(async () => {
  try {
    const session = await loadSession();
    if (session.state === 'unconfigured') return unconfigured(main);
    if (session.state === 'ready') return location.replace(home(session.role, next));
    if (session.state === 'unverified') return showVerify(session.user);
    if (next.startsWith('/registration/')) $('auth-lede').textContent = 'Sign in or create an account to register your team. You\'ll come straight back to registration.';
    setMode(new URLSearchParams(location.search).get('mode') === 'create' ? 'create' : 'signin');
    show('auth', false);
  } catch (error) {
    setMode('signin');
    show('auth', false);
    notice($('auth-notice'), friendly(error));
  }
})();
