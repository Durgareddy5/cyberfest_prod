import { doc, getDoc, setDoc, writeBatch, collection, serverTimestamp } from '/vendor/firebase.js';
import { db } from '/portal/firebase.js';
import { requireSession } from '/portal/session.js';
import { degrees, feePerMember, tracks, validateRegistration, years } from './rules.js';

const form = document.querySelector('#registration-form');
const content = document.querySelector('#step-content');
const notice = document.querySelector('#notice');
const actions = document.querySelector('#actions');
const steps = [...document.querySelectorAll('.steps li')];
const progress = document.querySelector('.progress');
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

// Registration writes straight to Firestore as the signed-in team lead (rules: firestore.rules).
// The team id is kept for this tab so a retry after a lost response reuses it instead of creating a second team.
const PENDING = 'cf27.pendingTeam';
const pending = {
  get() { try { return sessionStorage.getItem(PENDING); } catch { return null; } },
  set(v) { try { sessionStorage.setItem(PENDING, v); } catch { /* private mode */ } },
  clear() { try { sessionStorage.removeItem(PENDING); } catch { /* ignore */ } },
};

const state = { step: 0, track: '', teamName: '', teamSize: 0, members: [], leadEmail: '', uid: '' };
let busy = false;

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

function field(parent, { name, label, value = '', type = 'text', choices, max, change, autocomplete, inputmode, hint }) {
  const box = element('div', { class: 'field' });
  const attrs = { id: name, name, required: '', 'aria-describedby': `${name}-error${hint ? ` ${name}-hint` : ''}` };
  if (autocomplete) attrs.autocomplete = autocomplete;
  if (inputmode) attrs.inputmode = inputmode;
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

function pickTrack(view) {
  view.append(element('p', { class: 'lead' }, 'Pick the competition your team is entering. Team size includes the team lead.'));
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
  view.append(element('p', { class: 'lead' }, 'Member 1 is the team lead. Use a different email address for each member.'));
  for (let i = 0; i < state.teamSize; i++) {
    const member = state.members[i] ||= {};
    const fields = element('div', { class: 'field-grid' });
    const legend = element('legend', {}, `Member ${String(i + 1).padStart(2, '0')}`);
    if (i === 0) legend.append(element('b', {}, ' · Team lead'));
    const group = element('fieldset', { class: 'member' }, legend, fields);
    const add = (name, label, extra = {}) => field(fields, { ...extra, name: `member-${i}-${name}`, label, value: member[name], change: (v) => { member[name] = v; extra.change?.(v); } });
    add('name', 'Full name', { max: 120, autocomplete: i === 0 ? 'name' : 'off' });
    if (i === 0) member.email = state.leadEmail;
    const email = add('email', 'Email address', { type: 'email', max: 254, autocomplete: i === 0 ? 'email' : 'off', inputmode: 'email', hint: i === 0 ? 'Your signed-in email. Teammates join by signing in with the email you enter for them.' : undefined });
    if (i === 0) email.querySelector('input').readOnly = true;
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

function go(step, focus = true) {
  state.step = step;
  const labels = ['Choose a track', 'Set up your team', 'Member details', 'Review your team'];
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
    const roster = state.members.slice(0, state.teamSize).map((member, i) => [i === 0 ? 'Team lead' : `Member ${i + 1}`, (member.name || '').trim()]);
    view.append(element('p', { class: 'lead' }, 'Check your team before you register. Payment comes next, on your team page.'));
    facts(view, [['Track', tracks[state.track].name], ['Team name', state.teamName.trim()], ...roster, ['Total', rupees.format(state.teamSize * feePerMember), 'total']]);
  }
  const end = element('div', { class: 'end' });
  if (step > 0) {
    actions.append(button('Back', 'action secondary', () => go(step - 1)));
    end.append(button(step === 3 ? 'Register team' : 'Continue', 'action', null, true));
  }
  if (end.childElementCount) actions.append(end);
  content.replaceChildren(view);
  if (focus) heading.focus();
}

async function run(work) {
  if (busy) return;
  busy = true;
  message();
  form.querySelectorAll('button').forEach((control) => { control.disabled = true; });
  form.setAttribute('aria-busy', 'true');
  try { await work(); }
  catch (error) {
    message(error.code === 'unavailable' || error instanceof TypeError ? 'Could not reach registration. Check your connection and try again.' : error.message || 'Registration failed. Try again.');
  } finally {
    busy = false;
    form.querySelectorAll('button').forEach((control) => { control.disabled = false; });
    form.removeAttribute('aria-busy');
  }
}

const teamPage = () => location.assign('/dashboard/#payment');

async function createTeam(value) {
  const config = (await getDoc(doc(db, 'publicConfig', 'portal'))).data();
  if (!config?.registrationOpen) throw Error('Registration is not open right now.');
  let teamId = pending.get();
  if (!teamId) { teamId = doc(collection(db, 'teams')).id; pending.set(teamId); }
  // The displayed reference is reserved in teamRefs in the same batch; if it is already taken the batch is
  // refused, so retry with a fresh team id (and so a fresh reference).
  for (let attempt = 0; ; attempt++) {
    const reference = `CF27-${value.track === 'ctf' ? 'C' : 'H'}-${teamId.slice(0, 6).toUpperCase()}`;
    const batch = writeBatch(db);
    batch.set(doc(db, 'teams', teamId), {
      name: value.teamName, track: value.track, teamSize: value.teamSize, amount: value.teamSize * feePerMember,
      status: 'awaiting_payment', reference, leadUid: state.uid, links: { 0: state.uid }, roster: value.members.map((m) => m.name),
      utr: null, correctionNote: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      paymentReportedAt: null, confirmedAt: null, lastActivityId: null,
    });
    batch.set(doc(db, 'teamRefs', reference), { teamId });
    batch.set(doc(db, 'teams', teamId, 'private', 'contact'), { members: value.members });
    batch.update(doc(db, 'users', state.uid), { teamId });
    try {
      await batch.commit();
      break;
    } catch (error) {
      // If an earlier attempt already went through, the account is linked to a team: carry on.
      const profile = (await getDoc(doc(db, 'users', state.uid)).catch(() => null))?.data();
      if (profile?.teamId) { teamId = profile.teamId; break; }
      if (error.code === 'permission-denied' && attempt < 2) { teamId = doc(collection(db, 'teams')).id; pending.set(teamId); continue; }
      if (error.code === 'permission-denied') throw Error('Registration was refused. Check the details, or contact the organisers if registration should be open.');
      throw error;
    }
  }
  pending.clear();
  // Invitations let each teammate link their own account by signing in with the email entered here.
  await Promise.all(value.members.slice(1).map((m, i) => setDoc(doc(db, 'invites', `${teamId}_${i + 1}`), {
    teamId, slot: String(i + 1), email: m.email, teamName: value.teamName,
  }).catch(() => { /* recreated from the team page if this step is interrupted */ })));
  state.members = [];
  teamPage();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy || state.step === 0) return;
  state.members[0] = { ...(state.members[0] || {}), email: state.leadEmail };
  const { errors, value } = validateRegistration({ ...state, members: Array.from({ length: state.teamSize }, (_, i) => state.members[i]) });
  if (state.step === 1) {
    const teamErrors = Object.fromEntries(Object.entries(errors).filter(([name]) => name === 'teamName' || name === 'teamSize'));
    if (!validationErrors(teamErrors)) go(2);
  } else if (state.step === 2) {
    if (!validationErrors(errors)) go(3);
  } else if (Object.keys(errors).length) {
    go(errors.teamName || errors.teamSize ? 1 : 2);
    validationErrors(errors);
  } else {
    run(() => createTeam(value));
  }
});

// Sign-in is required; a lead with a team goes to their team page instead.
(async () => {
  content.replaceChildren(element('p', { class: 'lead' }, 'Checking your account…'));
  try {
    const session = await requireSession();
    if (!session) return;
    if (session.state === 'unconfigured') {
      content.replaceChildren(element('p', { class: 'lead' }, 'Registration opens soon.'));
      return;
    }
    if (session.profile?.teamId) { pending.clear(); teamPage(); return; }
    state.uid = session.user.uid;
    state.leadEmail = session.email;
    const config = (await getDoc(doc(db, 'publicConfig', 'portal'))).data();
    if (!config?.registrationOpen) {
      content.replaceChildren(element('h2', {}, 'Registration isn’t open yet'), element('p', { class: 'lead' }, 'Check back soon. Your account is ready, so you can register as soon as it opens.'));
      return;
    }
    go(0, false);
  } catch {
    content.replaceChildren(element('p', { class: 'lead' }, 'We couldn’t load registration.'));
    message('Reload the page to try again.');
  }
})();
