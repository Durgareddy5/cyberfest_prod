// Team page. Every member signs in with Google; the server (/api/team) decides what they may see:
//   pending   payment under verification: track, status, reference and group invite
//   rejected  payment not verified: the organiser's reason, and a new UTR while registration is open
//   onboarded verified by an organiser: the full team page
//   draft / none: not a registered team yet
import { api, onUser, post, signOut } from '/login/auth.js';
import { isPaymentUtr, paymentScreenshotError, paymentUtrError, paymentUtrLength } from '/registration/rules.js';
import { screenshotData, screenshotField } from '/registration/screenshot.js';
import { mountProblems } from '/dashboard/problems.js';

const form = document.getElementById('team-form');
const content = document.getElementById('team-content');
const notice = document.getElementById('notice');
const actions = document.getElementById('actions');
const account = document.querySelector('.desk > .account');
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
let user = null;
let current = null;
let busy = false;
let utr = '';
let shot = null;
let preparing = null;
let stopProblems = null;

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children.filter((child) => child != null && child !== ''));
  return node;
}

function message(text = '') {
  notice.textContent = text;
  notice.hidden = !text;
}

function button(label, click, className = 'action') {
  const control = element('button', { type: click ? 'button' : 'submit', class: className }, label);
  if (click) control.addEventListener('click', click);
  return control;
}

function link(label, href, className = 'action') {
  return element('a', { class: className, href }, label, element('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'));
}

function facts(rows) {
  const list = element('dl', { class: 'review' });
  for (const [name, value, cls = ''] of rows) if (value) list.append(element('div', { class: cls }, element('dt', {}, name), element('dd', {}, value)));
  return list;
}

function show(title, { badge, focus = true } = {}, ...children) {
  stopProblems?.();
  stopProblems = null;
  message();
  actions.replaceChildren();
  const heading = element('h2', { tabindex: '-1' }, title);
  const view = element('div', { class: 'view' });
  if (badge) view.append(element('p', { class: `badge ${badge[0]}` }, badge[1]));
  view.append(heading, ...children.filter(Boolean));
  content.replaceChildren(view);
  if (focus) heading.focus();
  return view;
}

function showAccount() {
  account.hidden = !user;
  if (!user) return;
  account.replaceChildren('Signed in as ', element('b', {}, user.email), button('Sign out', () => { if (!busy) signOut(); }, 'action link'));
}

function whatsappLink(team) {
  if (!team.whatsappUrl) return null;
  return element('a', {
    class: 'action', href: team.whatsappUrl, target: '_blank', rel: 'noopener noreferrer',
    'aria-label': 'Join WhatsApp group (opens in a new tab)',
  }, 'Join WhatsApp group', element('span', { 'aria-hidden': 'true' }, '↗'));
}

function pending(team, focus) {
  show('Your payment is being verified.', { badge: ['pending', 'Payment under verification'], focus },
    facts([['Track', team.track], ['Registration reference', team.reference, 'ref']]),
    whatsappLink(team),
    element('p', { class: 'next' }, 'Your registration has been received. The organisers are checking your payment against their records. Your team details will appear here once your team is onboarded. Keep your reference handy if you contact the organisers.'));
  actions.append(link('Contact the organisers', '/#contact', 'action secondary'));
}

function utrField() {
  const box = element('div', { class: 'field' });
  const input = element('input', {
    id: 'transactionReference', name: 'transactionReference', type: 'text', inputmode: 'numeric', autocomplete: 'off',
    required: '', 'aria-describedby': 'transactionReference-hint transactionReference-error',
  });
  input.maxLength = paymentUtrLength;
  input.value = utr;
  const error = element('span', { class: 'field-error', id: 'transactionReference-error', hidden: '' });
  input.addEventListener('input', () => { utr = input.value; input.removeAttribute('aria-invalid'); error.hidden = true; });
  box.append(element('label', { for: 'transactionReference' }, 'Correct transaction reference (UTR ID)'), input,
    element('span', { class: 'hint', id: 'transactionReference-hint' }, 'Enter exactly 12 digits from your payment app.'), error);
  return box;
}

function fieldError(name, text) {
  const input = document.getElementById(name);
  const error = document.getElementById(`${name}-error`);
  if (!input || !error) return;
  input.setAttribute('aria-invalid', 'true');
  error.textContent = text;
  error.hidden = false;
  input.focus();
}

function rejected(team, focus) {
  const reason = team.reason ? element('p', { class: 'reason' }, element('b', {}, 'Reason from the organisers'), team.reason) : null;
  if (!team.canResubmit) {
    show('Your payment could not be verified.', { badge: ['rejected', 'Payment not verified'], focus }, reason,
      facts([['Track', team.track], ['Registration reference', team.reference, 'ref']]),
      element('p', { class: 'next' }, 'Registration is closed, so a new payment reference cannot be submitted here. Contact the organisers with your registration reference.'));
    actions.append(link('Contact the organisers', '/#contact'));
    return;
  }
  const { config } = team;
  const pay = element('div', { class: 'pay' });
  const image = element('img', { class: 'qr', src: config.qrImageUrl, width: '232', height: '232', alt: `Payment QR for ${config.payee}` });
  image.addEventListener('error', () => message('The payment QR could not load. Reload the page.'));
  const copy = element('div', { class: 'pay-copy' });
  if (config.demo) copy.append(element('p', { class: 'test' }, 'Test QR · Do not pay'));
  copy.append(element('p', { class: 'amount' }, rupees.format(team.amount)),
    element('p', {}, `If your team has not paid yet, pay this amount to ${config.payee} in one transaction. Then enter the correct UTR and a screenshot of the payment. Any team member can submit them.`),
    element('div', { class: 'proof' }, utrField(), screenshotField({
      shot,
      change: (next) => { shot = next; },
      busy: (task) => { preparing = task.finally(() => { preparing = null; }); },
    })));
  pay.append(element('div', { class: 'qr-frame' }, image,
    element('a', { class: 'qr-link', href: config.qrImageUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open the QR to save it ↗')), copy);
  show('Your payment could not be verified.', { badge: ['rejected', 'Payment not verified'], focus }, reason,
    facts([['Track', team.track], ['Registration reference', team.reference, 'ref']]), pay);
  actions.append(link('Contact the organisers', '/#contact', 'action link'),
    element('div', { class: 'end' }, button('Submit corrected UTR', null)));
}

function onboarded(team, focus) {
  const roster = element('div', { class: 'roster' }, ...team.members.map((member) => element('article', { class: 'person' },
    element('h3', {}, member.name, member.leader ? element('span', { class: 'tag lead-tag' }, 'Leader') : null, member.you ? element('span', { class: 'tag you-tag' }, 'You') : null),
    facts([
      ['Email', member.email], ['Phone', member.phone], ['College', member.institution], ['Year', member.year ? `Year ${member.year}` : ''],
      ['Degree', member.degree === 'Other' ? member.degreeOther : member.degree], ['Department', member.department],
    ]))));
  // Confirmed Hackathon teams also get their problem statement section; the server checks this again.
  const problems = team.track === 'Hackathon' ? element('div', { class: 'ps-holder' }) : null;
  show(team.teamName, { badge: ['onboarded', 'Onboarded · Payment verified'], focus },
    element('p', { class: 'lead' }, `You're in for CyberFest 2027. See you at CBIT on 29–30 January 2027.`),
    facts([
      ['Track', team.trackName], ['Registration reference', team.reference, 'ref'],
      ['Team total', `${rupees.format(team.amount)} · UTR ending ${team.utrEnding}`],
      ['Verified', team.verifiedAt ? dateTime.format(new Date(team.verifiedAt)) : ''],
    ]),
    whatsappLink(team),
    problems,
    element('p', { class: 'section-label' }, `Team members · ${team.members.length}`),
    roster);
  if (problems) stopProblems = mountProblems(problems, { api, post, onSignedOut: () => signOut() });
  actions.append(link('Event details', '/#event', 'action secondary'), link('Contact the organisers', '/#contact', 'action link'));
}

function render(team, focus = false) {
  current = team;
  if (team.state === 'onboarded') return onboarded(team, focus);
  if (team.state === 'rejected') return rejected(team, focus);
  if (team.state === 'pending') return pending(team, focus);
  if (team.state === 'draft') {
    show('Your registration is not finished.', { focus },
      element('p', { class: 'lead' }, 'Your team is saved as a private draft. It counts only after you pay and submit the payment reference (UTR).'));
    actions.append(link('Continue to payment', '/registration/'));
    return;
  }
  show('You are not on a registered team.', { focus },
    element('p', { class: 'lead' }, 'A team appears here once its leader has paid and submitted the payment reference. If your leader registered you with a different email, sign out and use that Google account.'));
  actions.append(link('Register a team', '/registration/'), button('Use another account', () => { if (!busy) signOut(); }, 'action secondary'));
}

async function load(focus = false) {
  try {
    render(await api('/api/team'), focus);
  } catch (error) {
    if (error.status === 401) { signOut(); return; }
    show('We could not load your team.', { focus }, element('p', { class: 'lead' }, 'Check your connection, then try again.'));
    actions.append(button('Try again', () => run(() => load(true))));
    message(error.message);
  }
}

async function run(work) {
  if (busy) return;
  busy = true;
  message();
  const controls = [...form.querySelectorAll('button')];
  controls.forEach((control) => { control.disabled = true; });
  form.setAttribute('aria-busy', 'true');
  try { await work(); }
  catch (error) {
    if (error.status === 401) { signOut(); return; }
    if (error.fields?.paymentScreenshot) fieldError('paymentScreenshot', error.fields.paymentScreenshot);
    if (error.fields?.transactionReference) fieldError('transactionReference', error.fields.transactionReference);
    message(error.name === 'TimeoutError' || error instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : error.message);
    // The status may have changed meanwhile (for example registration closed): refresh without losing the message.
    if (error.status === 409 || error.status === 503) { const text = notice.textContent; await load(); message(text); }
  } finally {
    busy = false;
    form.querySelectorAll('button').forEach((control) => { control.disabled = false; });
    form.removeAttribute('aria-busy');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy || current?.state !== 'rejected' || !current.canResubmit) return;
  if (preparing) { message('Wait a moment: the screenshot is still being prepared.'); return; }
  // Show both problems at once; the first one gets the focus.
  if (!shot) fieldError('paymentScreenshot', paymentScreenshotError);
  if (!isPaymentUtr(utr)) fieldError('transactionReference', paymentUtrError);
  if (!shot || !isPaymentUtr(utr)) return;
  run(async () => {
    const paymentScreenshot = await screenshotData(shot);
    const result = await post('/api/team?operation=resubmit', { transactionReference: utr, paymentScreenshot });
    utr = '';
    shot = null;
    render(result, true);
    message();
  });
});

onUser((signedIn) => {
  user = signedIn;
  showAccount();
  // The team page is for signed-in people only; the login page sends them back here.
  if (!user) { location.replace('/login/'); return; }
  load();
});

// Coming back to the tab: show the latest status (for example after an organiser verifies the payment).
let lastCheck = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !user || busy || Date.now() - lastCheck < 5000) return;
  lastCheck = Date.now();
  load();
});
