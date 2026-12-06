// Login page: Google sign-in, then the server (/api/me) says whether this person is an organiser,
// a member of a registered team, or neither. The page only displays what the server decided.
import { api, onUser, signIn, signOut } from '/login/auth.js';

const content = document.getElementById('login-content');
const notice = document.getElementById('notice');
const statusLabels = {
  awaiting_payment: 'Awaiting payment',
  pending_verification: 'Payment pending verification',
  confirmed: 'Confirmed',
  rejected: 'Payment rejected',
};
const googleMark = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'onclick') node.addEventListener('click', value);
    else node.setAttribute(name, value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

function message(text) {
  notice.textContent = text || '';
  notice.hidden = !text;
}

function show(view, focus = true) {
  const heading = view.querySelector('h2');
  if (heading) heading.tabIndex = -1;
  content.replaceChildren(view);
  if (focus && heading) heading.focus();
}

function button(label, onclick, variant = '') {
  return element('button', { type: 'button', class: ('action ' + variant).trim(), onclick }, label);
}

function account(user) {
  return element('p', { class: 'account' }, 'Signed in as', element('b', {}, user.email));
}

function signedOut() {
  const google = element('button', { type: 'button', class: 'action google', onclick: start });
  google.innerHTML = googleMark;
  google.append('Continue with Google');
  return element('div', { class: 'view' },
    element('h2', {}, 'Sign in to continue'),
    element('p', { class: 'lead' }, 'Use the Google account your team registered with. Every team member can log in with their own account. Organisers use their approved account.'),
    element('div', { class: 'actions' }, google));
}

function organiserView(me) {
  return element('div', { class: 'view' },
    element('p', { class: 'role' }, 'Organiser'),
    element('h2', {}, `Welcome${me.name ? ', ' + me.name.split(' ')[0] : ''}.`),
    account(me),
    element('p', { class: 'soon' }, 'The organiser dashboard is on its way. You will manage teams and payments here.'),
    element('div', { class: 'actions' }, button('Sign out', leave, 'secondary')));
}

function teamView(me) {
  const list = element('div', { class: 'teams' }, ...me.teams.map((team) => element('article', { class: 'team' },
    element('h3', {}, team.teamName, element('span', { class: 'tag' }, team.track)),
    element('dl', { class: 'review' },
      element('div', { class: 'ref' }, element('dt', {}, 'Reference'), element('dd', {}, team.reference)),
      element('div', {}, element('dt', {}, 'Status'), element('dd', {}, statusLabels[team.status] || team.status)),
      element('div', {}, element('dt', {}, 'Your role'), element('dd', {}, team.leader ? 'Team leader' : 'Team member'))))));
  return element('div', { class: 'view' },
    element('p', { class: 'role' }, 'Team member'),
    element('h2', {}, `Welcome${me.name ? ', ' + me.name.split(' ')[0] : ''}.`),
    account(me),
    list,
    element('p', { class: 'soon' }, 'Your full team dashboard is on its way.'),
    element('div', { class: 'actions' }, button('Sign out', leave, 'secondary')));
}

function notRegisteredView(me) {
  return element('div', { class: 'view' },
    element('p', { class: 'role none' }, 'Not registered'),
    element('h2', {}, 'You are not on a registered team.'),
    account(me),
    element('p', { class: 'lead' }, 'If your team leader registered you with a different email, sign out and use that Google account. Otherwise, register a team to take part.'),
    element('div', { class: 'actions' },
      element('a', { class: 'action', href: '/registration/' }, 'Register a team', element('span', { class: 'arrow', 'aria-hidden': 'true' }, '→')),
      button('Use another account', leave, 'secondary')));
}

let busy = false;
async function withBusy(work) {
  if (busy) return;
  busy = true;
  const controls = [...content.querySelectorAll('button')];
  controls.forEach((control) => { control.disabled = true; });
  try { await work(); } finally {
    busy = false;
    controls.forEach((control) => { control.disabled = false; });
  }
}

const signInErrors = {
  'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.',
  'auth/unauthorized-domain': 'Sign-in is not enabled on this web address yet. Please contact the organisers.',
  'auth/network-request-failed': 'Could not reach Google. Check your connection and try again.',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
};

function start() {
  message();
  return withBusy(async () => {
    try {
      await signIn();
    } catch (error) {
      // Closing the Google window is a choice, not an error.
      if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') return;
      message(signInErrors[error?.code] || 'Sign-in did not complete. Please try again.');
    }
  });
}

function leave() {
  message();
  return withBusy(() => signOut());
}

async function load(user) {
  try {
    const me = await api('/api/me');
    if (me.role === 'admin') show(organiserView(me));
    else if (me.role === 'team') show(teamView(me));
    else show(notRegisteredView(me));
  } catch (error) {
    if (error.status === 401) { await signOut(); message(error.message); return; }
    show(element('div', { class: 'view' },
      element('h2', {}, 'We could not check your account.'),
      account({ email: user.email }),
      element('div', { class: 'actions' }, button('Try again', () => withBusy(() => load(user))), button('Sign out', leave, 'secondary'))));
    message(error.message);
  }
}

onUser((user) => {
  if (!user) { show(signedOut(), false); return; }
  show(element('div', { class: 'view' }, element('p', { class: 'lead' }, 'Checking your account…')), false);
  load(user);
});
