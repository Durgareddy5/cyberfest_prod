// Team registration. The leader signs in with Google, fills in the team, reaches the payment step (which saves a
// private draft and reserves the members for 60 minutes), pays, and submits the UTR. Only then does the team count.
import { api, onUser, post, signIn, signOut } from '/login/auth.js';
import { degrees, feePerMember, isPaymentUtr, paymentScreenshotError, paymentUtrError, paymentUtrLength, tracks, validateRegistration, years } from './rules.js';
import { screenshotData, screenshotField } from './screenshot.js';

const form = document.querySelector('#registration-form');
const content = document.querySelector('#step-content');
const notice = document.querySelector('#notice');
const actions = document.querySelector('#actions');
const stepList = document.querySelector('.steps');
const steps = [...stepList.querySelectorAll('li')];
const progress = document.querySelector('.progress');
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const googleMark = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

const state = { user: null, step: 0, track: '', teamName: '', teamSize: 0, members: [], config: null, amount: 0, holdUntil: 0, transactionReference: '', screenshot: null };
let busy = false;
let preparing = null;
let timer = 0;

function element(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(options)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function button(label, className, click, arrow = false) {
  const control = element('button', { class: className, type: click ? 'button' : 'submit' }, label);
  if (arrow) control.append(element('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'));
  if (click) control.addEventListener('click', click);
  return control;
}

function message(text = '') {
  notice.textContent = text;
  notice.hidden = !text;
}

function field(parent, { name, label, value = '', type = 'text', choices, max, change, autocomplete, inputmode, hint, readonly }) {
  const box = element('div', { class: 'field' });
  const attrs = { id: name, name, required: '', 'aria-describedby': `${name}-error${hint ? ` ${name}-hint` : ''}` };
  if (autocomplete) attrs.autocomplete = autocomplete;
  if (inputmode) attrs.inputmode = inputmode;
  if (readonly) attrs.readonly = '';
  const control = choices ? element('select', attrs, element('option', { value: '' }, 'Select')) : element('input', { ...attrs, type });
  if (max) control.maxLength = max;
  if (choices) for (const option of choices) control.append(element('option', { value: option }, option));
  control.value = value ?? '';
  const error = element('span', { class: 'field-error', id: `${name}-error`, hidden: '' });
  control.addEventListener(choices ? 'change' : 'input', () => {
    control.removeAttribute('aria-invalid');
    error.hidden = true;
    change?.(control.value);
  });
  box.append(element('label', { for: name }, label));
  box.append(control);
  if (hint) box.append(element('span', { class: 'hint', id: `${name}-hint` }, hint));
  box.append(error);
  parent.append(box);
  return box;
}

function validationErrors(errors) {
  // Revalidation replaces earlier errors, so a corrected field (or its former duplicate) is cleared.
  for (const control of content.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');
  for (const error of content.querySelectorAll('.field-error')) error.hidden = true;
  let first;
  for (const [name, detail] of Object.entries(errors)) {
    const control = document.getElementById(name);
    const error = document.getElementById(`${name}-error`);
    if (!control || !error) continue;
    control.setAttribute('aria-invalid', 'true');
    error.textContent = detail;
    error.hidden = false;
    first ||= control;
  }
  first?.focus();
  return Boolean(first);
}

// Google sign-in problems, in plain words. Firebase's own messages ("auth/internal-error") are not shown.
const signInErrors = {
  'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.',
  'auth/unauthorized-domain': 'Sign-in is not enabled on this web address yet. Please contact the organisers.',
  'auth/network-request-failed': 'Could not reach Google. Check your connection and try again.',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  // Google's sign-in script could not start, usually an outdated copy of the page in the browser.
  'auth/internal-error': 'Google sign-in could not start. Reload or hard refresh the page (Ctrl + Shift + R, or Cmd + Shift + R on a Mac) and try again.',
};

// "Signed in as … · Sign out", above the steps.
const account = element('p', { class: 'account', hidden: '' });
stepList.before(account);
function showAccount() {
  account.hidden = !state.user;
  if (!state.user) return;
  const out = element('button', { type: 'button', class: 'action link' }, 'Sign out');
  out.addEventListener('click', () => { if (!busy) signOut(); });
  account.replaceChildren('Signed in as ', element('b', {}, state.user.email), out);
}

// Screens outside the five steps (sign in, already registered, closed, submitted) hide the step bar.
function page(title, ...children) {
  clearInterval(timer);
  stepList.hidden = true;
  progress.hidden = true;
  actions.replaceChildren();
  message();
  const heading = element('h2', { tabindex: '-1' }, title);
  content.replaceChildren(element('div', { class: 'view' }, heading, ...children));
  return heading;
}

function linkButton(label, href, className = 'action') {
  return element('a', { class: className, href }, label, element('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'));
}

function showSignIn() {
  const google = button('', 'action google', () => run(async () => { await signIn(); }, true));
  google.innerHTML = googleMark;
  google.append('Continue with Google');
  page('Sign in to register',
    element('p', { class: 'lead' }, 'The team leader registers the team. Sign in with your Google account: you will be member 1. Your team members log in later with the Google emails you enter for them.'));
  actions.append(google);
}

function showRegistered(track) {
  page('You are already registered.',
    element('p', { class: 'lead' }, `You are on ${track ? `a ${track} team` : 'a team'} for CyberFest 2027. Each person can join only one team, in one track.`));
  actions.append(linkButton('Go to your team page', '/dashboard/'));
}

function showClosed() {
  page('Registration is closed.',
    element('p', { class: 'lead' }, 'CyberFest 2027 is no longer accepting new teams or payments. If your team has already registered, log in to see its status.'));
  actions.append(linkButton('Log in', '/login/', 'action secondary'), element('a', { class: 'action link', href: '/#contact' }, 'Contact the organisers'));
}

function showSubmitted(result) {
  const heading = page('Registration submitted.',
    element('p', { class: 'status' }, 'Payment under verification'));
  facts(heading.parentElement, [['Track', result.track], ['Registration reference', result.reference, 'ref']]);
  heading.parentElement.append(element('p', { class: 'lead', style: 'margin-top:20px' },
    'Keep this reference. The organisers will verify your payment and onboard your team. Your full team page opens after that. Every member can log in with their Google account to check the status.'));
  if (result.whatsappUrl) {
    heading.parentElement.append(element('a', {
      class: 'action', style: 'margin-top:24px', href: result.whatsappUrl, target: '_blank', rel: 'noopener noreferrer',
      'aria-label': 'Join WhatsApp group (opens in a new tab)',
    }, 'Join WhatsApp group', element('span', { 'aria-hidden': 'true' }, '↗')));
  }
  actions.append(linkButton('Go to your team page', '/dashboard/'));
  heading.focus();
}

function pickTrack(view) {
  view.append(element('p', { class: 'lead' }, 'Pick the competition your team is entering. Team size includes the team lead. Each person can join only one team.'));
  const list = element('div', { class: 'tracks' });
  const options = [['ctf', 'Capture The Flag', 'Solve security challenges and capture hidden flags.', '1–3'], ['hackathon', 'Hackathon', 'Build a working prototype for a security problem.', '3–5']];
  for (const [id, name, description, size] of options) {
    const option = button('', 'track', () => {
      if (state.track !== id) {
        state.track = id;
        state.teamSize = tracks[id].min;
      }
      go(1);
    });
    option.setAttribute('aria-pressed', String(state.track === id));
    option.setAttribute('aria-label', `${name}, ${size} members per team`);
    option.append(element('strong', {}, name), element('span', { class: 'desc' }, description),
      element('span', { class: 'size' }, element('b', {}, size), 'members per team'), element('span', { class: 'go', 'aria-hidden': 'true' }, '→'));
    list.append(option);
  }
  view.append(list);
}

function team(view) {
  const limits = tracks[state.track];
  view.append(element('p', { class: 'lead' }, `${limits.name} · ${limits.min}–${limits.max} members including the team lead.`));
  const grid = element('div', { class: 'field-grid' });
  field(grid, { name: 'teamName', label: 'Team name', max: 80, value: state.teamName, autocomplete: 'off', hint: 'At least 3 characters.', change: (v) => { state.teamName = v; } });
  field(grid, { name: 'teamSize', label: 'Team size', choices: Array.from({ length: limits.max - limits.min + 1 }, (_, i) => String(limits.min + i)), value: String(state.teamSize), change: (v) => { state.teamSize = Number(v); } });
  view.append(grid);
}

function memberForms(view) {
  view.append(element('p', { class: 'lead' }, 'Member 1 is you, the team lead. For every member, enter the Google account email they will log in with: that is how they reach the team page.'));
  for (let i = 0; i < state.teamSize; i++) {
    const member = state.members[i] ||= {};
    if (i === 0) member.email = state.user.email;
    const fields = element('div', { class: 'field-grid' });
    const legend = element('legend', {}, `Member ${String(i + 1).padStart(2, '0')}`);
    if (i === 0) legend.append(element('b', {}, ' · Team lead'));
    const group = element('fieldset', { class: 'member' }, legend, fields);
    const add = (name, label, extra = {}) => field(fields, { ...extra, name: `member-${i}-${name}`, label, value: member[name], change: (v) => { member[name] = v; extra.change?.(v); } });
    add('name', 'Full name', { max: 120, autocomplete: i === 0 ? 'name' : 'off' });
    add('email', 'Google account email', i === 0
      ? { type: 'email', readonly: true, hint: 'Your Google account.' }
      : { type: 'email', max: 254, autocomplete: 'off', inputmode: 'email', hint: 'They log in with this Google account.' });
    add('phone', 'Phone number', { type: 'tel', max: 32, autocomplete: i === 0 ? 'tel' : 'off', inputmode: 'numeric' });
    add('institution', 'College or institution', { max: 120, autocomplete: i === 0 ? 'organization' : 'off' });
    add('year', 'Year of study', { choices: years });
    let other;
    const degree = add('degree', 'Degree', { choices: degrees, change: (v) => {
      other.hidden = v !== 'Other';
      if (other.hidden) { member.degreeOther = ''; other.querySelector('input').value = ''; }
    } });
    other = add('degreeOther', 'Your degree', { max: 80 });
    other.hidden = degree.querySelector('select').value !== 'Other';
    add('department', 'Branch or department', { max: 120 });
    view.append(group);
  }
}

function facts(view, data) {
  const list = element('dl', { class: 'review' });
  for (const [name, value, cls = ''] of data) list.append(element('div', { class: cls }, element('dt', {}, name), element('dd', {}, value)));
  view.append(list);
}

function holdText() {
  const left = state.holdUntil - Date.now();
  if (left <= 0) return 'Your 60-minute reservation has ended. You can still submit: we will check that your members are still free.';
  const minutes = Math.max(1, Math.ceil(left / 60000));
  return `Your members are reserved for ${minutes} more minute${minutes === 1 ? '' : 's'}. Pay and submit your UTR before then.`;
}

function payment(view) {
  const { config } = state;
  const hold = element('p', { class: 'hold' }, holdText());
  view.append(hold);
  timer = setInterval(() => { hold.textContent = holdText(); }, 30000);
  facts(view, [['Track', tracks[state.track].name], ['Team name', state.teamName], ['Members', String(state.teamSize)], ['Team total', rupees.format(state.amount), 'total']]);
  const pay = element('div', { class: 'pay' });
  const frame = element('div', { class: 'qr-frame' });
  const image = element('img', { class: 'qr', src: config.qrImageUrl, width: '232', height: '232', alt: `Payment QR for ${config.payee}` });
  image.addEventListener('error', () => message('The payment QR could not load. Reload the page.'));
  frame.append(image, element('a', { class: 'qr-link', href: config.qrImageUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open the QR to save it ↗'));
  const copy = element('div', { class: 'pay-copy' });
  if (config.demo) copy.append(element('p', { class: 'test' }, 'Test QR · Do not pay'));
  copy.append(element('p', { class: 'amount' }, rupees.format(state.amount)),
    element('p', {}, `Pay this amount to ${config.payee} in one transaction.`),
    element('p', { class: 'hint' }, 'Your team is registered only after you submit the payment reference and screenshot. Until then it is a private draft.'));
  const proof = element('div', { class: 'proof' });
  field(proof, {
    name: 'transactionReference',
    label: 'Transaction reference (UTR ID)',
    hint: 'Enter exactly 12 digits from your payment app.',
    inputmode: 'numeric',
    max: paymentUtrLength,
    value: state.transactionReference,
    autocomplete: 'off',
    change: (value) => { state.transactionReference = value; },
  });
  proof.append(screenshotField({
    shot: state.screenshot,
    change: (shot) => { state.screenshot = shot; },
    busy: (task) => { preparing = task.finally(() => { preparing = null; }); },
  }));
  copy.append(proof);
  pay.append(frame, copy);
  view.append(pay);
}

function go(step, focus = true) {
  clearInterval(timer);
  state.step = step;
  stepList.hidden = false;
  progress.hidden = false;
  const labels = ['Choose a track', 'Set up your team', 'Member details', 'Review your team', 'Pay and submit'];
  const heading = element('h2', { tabindex: '-1' }, labels[step]);
  steps.forEach((item, i) => {
    if (i === step) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    item.classList.toggle('done', i < step);
  });
  progress.style.setProperty('--p', String(step / 4));
  message();
  const view = element('div', { class: 'view' }, heading);
  actions.replaceChildren();
  if (step === 0) pickTrack(view);
  if (step === 1) team(view);
  if (step === 2) memberForms(view);
  if (step === 3) {
    const roster = state.members.slice(0, state.teamSize).map((member, i) => [i === 0 ? 'Team lead' : `Member ${i + 1}`, `${(member.name || '').trim()} · ${(member.email || '').trim()}`]);
    view.append(element('p', { class: 'lead' }, 'Check your team. The next step reserves these members for 60 minutes while you pay. Nothing is registered until you submit the payment reference.'));
    facts(view, [['Track', tracks[state.track].name], ['Team name', state.teamName.trim()], ...roster, ['Total', rupees.format(state.teamSize * feePerMember), 'total']]);
  }
  if (step === 4) payment(view);
  const end = element('div', { class: 'end' });
  if (step > 0 && step < 4) {
    actions.append(button('Back', 'action secondary', () => go(step - 1)));
    end.append(button(step === 3 ? 'Continue to payment' : 'Continue', 'action', null, true));
  }
  if (step === 4) {
    actions.append(button('Edit team', 'action secondary', () => go(3)), button('Cancel registration', 'action link', cancel));
    end.append(button('Submit payment', 'action', null, true));
  }
  if (end.childElementCount) actions.append(end);
  content.replaceChildren(view);
  if (focus) heading.focus();
}

function cancel() {
  if (!window.confirm('Cancel this registration? Your team details will be deleted and your members released.')) return;
  run(async () => {
    await post('/api/registration?operation=discard');
    Object.assign(state, { step: 0, track: '', teamName: '', teamSize: 0, members: [], amount: 0, holdUntil: 0, transactionReference: '', screenshot: null });
    go(0);
  });
}

// Show where the signed-in leader stands, as decided by the server.
function route(result, focus = false) {
  if (result.state === 'registered') return showRegistered(result.track);
  if (result.state === 'closed') return showClosed();
  state.config = result.config;
  if (result.state === 'draft') {
    const { draft } = result;
    Object.assign(state, { track: draft.track, teamName: draft.teamName, teamSize: draft.teamSize, members: draft.members, amount: draft.amount, holdUntil: draft.holdUntil });
    // A draft saved under older rules (for example, two members with one phone number) is corrected before paying.
    const { errors } = validateRegistration({ track: draft.track, teamName: draft.teamName, teamSize: draft.teamSize, members: draft.members });
    if (Object.keys(errors).length) {
      go(errors.teamName || errors.teamSize ? 1 : 2, focus);
      validationErrors(errors);
      return message('Your saved team details need a correction before you pay. Fix the highlighted fields, then continue.');
    }
    return go(4, focus);
  }
  if (!state.members[0]?.name && state.user.displayName) state.members[0] = { ...state.members[0], name: state.user.displayName };
  return go(state.step < 4 ? state.step : 0, focus);
}

// Server answers that move the leader to another screen.
function redirect(error) {
  if (error.status === 401) { signOut(); return true; }
  if (error.state === 'registered') { showRegistered(); return true; }
  if (error.state === 'closed') { showClosed(); return true; }
  return false;
}

async function run(work, quiet = false) {
  if (busy) return;
  busy = true;
  message();
  const controls = [...form.querySelectorAll('button')];
  controls.forEach((control) => { control.disabled = true; });
  form.setAttribute('aria-busy', 'true');
  try { await work(); }
  catch (error) {
    if (quiet && /popup-closed|cancelled-popup/.test(error?.code || '')) return;
    if (redirect(error)) { message(error.message); return; }
    if (error.fields) {
      const memberField = Object.keys(error.fields).some((name) => name.startsWith('member-'));
      const teamField = error.fields.teamName || error.fields.teamSize;
      if (!error.fields.transactionReference && !error.fields.paymentScreenshot) go(teamField ? 1 : memberField ? 2 : state.step);
      validationErrors(error.fields);
    }
    message(String(error.code || '').startsWith('auth/') ? signInErrors[error.code] || 'Sign-in did not complete. Please try again.'
      : error.name === 'TimeoutError' || error instanceof TypeError ? 'Could not reach registration. Check your connection and try again.' : error.message);
  } finally {
    busy = false;
    form.querySelectorAll('button').forEach((control) => { control.disabled = false; });
    form.removeAttribute('aria-busy');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy || !state.user || stepList.hidden || state.step === 0) return;
  if (state.step === 4) {
    const reference = state.transactionReference;
    if (preparing) { message('Wait a moment: the screenshot is still being prepared.'); return; }
    const errors = {};
    if (!isPaymentUtr(reference)) errors.transactionReference = paymentUtrError;
    if (!state.screenshot) errors.paymentScreenshot = paymentScreenshotError;
    if (validationErrors(errors)) return;
    run(async () => {
      const paymentScreenshot = await screenshotData(state.screenshot);
      const result = await post('/api/registration?operation=pay', { transactionReference: reference, paymentScreenshot });
      Object.assign(state, { step: 0, track: '', teamName: '', teamSize: 0, members: [], transactionReference: '', screenshot: null });
      showSubmitted(result);
    });
    return;
  }
  const { errors, value } = validateRegistration({ ...state, members: Array.from({ length: state.teamSize }, (_, i) => state.members[i]) });
  if (state.step === 1) {
    const teamErrors = Object.fromEntries(Object.entries(errors).filter(([name]) => name === 'teamName' || name === 'teamSize'));
    if (!validationErrors(teamErrors)) go(2);
  } else if (state.step === 2) {
    if (!validationErrors(errors)) go(3);
  } else {
    run(async () => {
      const result = await post('/api/registration?operation=hold', value);
      Object.assign(state, { amount: result.amount, holdUntil: result.holdUntil });
      go(4);
    });
  }
});

async function load(focus = false) {
  try {
    route(await api('/api/registration?operation=start'), focus);
  } catch (error) {
    if (redirect(error)) { message(error.message); return; }
    page('We could not check your registration.', element('p', { class: 'lead' }, 'Check your connection, then try again.'));
    actions.append(button('Try again', 'action', () => run(() => load(true))));
    message(error.message);
  }
}

onUser((user) => {
  state.user = user;
  showAccount();
  if (!user) {
    Object.assign(state, { step: 0, track: '', teamName: '', teamSize: 0, members: [], amount: 0, holdUntil: 0, transactionReference: '', screenshot: null });
    showSignIn();
    return;
  }
  page('Checking your registration…');
  load();
});

// Returning from a payment app: refresh the payment step, in case registration closed meanwhile.
let lastCheck = 0;
function recheck() {
  if (document.visibilityState !== 'visible' || !state.user || state.step !== 4 || stepList.hidden || busy || Date.now() - lastCheck < 5000) return;
  lastCheck = Date.now();
  run(() => load());
}
document.addEventListener('visibilitychange', recheck);
window.addEventListener('pageshow', (event) => { if (event.persisted) recheck(); });
