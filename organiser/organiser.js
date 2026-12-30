// Organiser desk. Organisers sign in with Google; the server (/api/admin) checks ADMIN_EMAILS on every request.
// List of registered teams (never drafts) -> one team at a time: compare the UTR and screenshot with the
// accounts statement, then confirm (onboard) or reject with a reason. Also: open/close registration,
// remove a team, remove rejected teams after closing, and CSV exports.
import { api, onUser, post, signOut } from '/login/auth.js';
import { tracks } from '/registration/rules.js';
import { asText, downloadCsv, isoTime } from '/organiser/csv.js';
import { clearMoveDraft, initProblems, route as routeProblems } from '/organiser/problems.js';

const board = document.getElementById('board');
const sections = document.getElementById('sections');
const pageTitle = document.getElementById('page-title');
const headline = document.getElementById('headline');
const notice = document.getElementById('notice');
const done = document.getElementById('done');
const account = document.querySelector('.desk > .account');
const askDialog = document.getElementById('ask');
const viewer = document.getElementById('viewer');
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const statusLabel = { pending_verification: 'To verify', confirmed: 'Onboarded', rejected: 'Rejected' };
const statusClass = { pending_verification: 'pending', confirmed: 'onboarded', rejected: 'rejected' };
const tabs = [['pending_verification', 'To verify'], ['confirmed', 'Onboarded'], ['rejected', 'Rejected'], ['all', 'All']];

let user = null;
let teams = [];
let registration = null;
let whatsappUrl = '';
// The board is rebuilt often (tabs, filters, refresh): keep the panel open and an unsaved link in place.
const invitePanel = { open: false, draft: null };
let busy = false;
let queue = [];
const filter = { status: 'pending_verification', track: 'all', query: '' };
const shots = new Map();

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((child) => child != null && child !== false && child !== ''));
  return node;
}

const button = (label, click, className = 'action', extra = {}) => element('button', { type: 'button', class: className, onclick: click, ...extra }, ...[label].flat());
const when = (millis) => (millis ? dateTime.format(new Date(millis)) : '—');
const trackName = (track) => tracks[track]?.name || track;
const shortTrack = (track) => ({ ctf: 'CTF', hackathon: 'Hackathon' })[track] || track;

function message(text = '') { notice.textContent = text; notice.hidden = !text; }
function success(text = '') { done.textContent = text; done.hidden = !text; }

function chip(status) {
  return element('span', { class: `chip ${statusClass[status] || ''}` }, statusLabel[status] || status);
}

function facts(rows, className = 'review') {
  const list = element('dl', { class: className });
  for (const [name, value, cls] of rows) if (value) list.append(element('div', { class: cls || false }, element('dt', {}, name), element('dd', {}, value)));
  return list;
}

// ---- Data ----------------------------------------------------------------------------------------------

function matches(team) {
  if (filter.status !== 'all' && team.status !== filter.status) return false;
  if (filter.track !== 'all' && team.track !== filter.track) return false;
  const query = filter.query.trim().toLowerCase();
  if (!query) return true;
  const haystack = [team.teamName, team.reference, team.utr, ...team.members.flatMap((m) => [m.name, m.email, m.phone])].join(' ').toLowerCase();
  return haystack.includes(query);
}

function visible() {
  const list = teams.filter(matches);
  // The verification queue runs oldest first; every other list shows the latest first.
  const oldestFirst = filter.status === 'pending_verification';
  return list.sort((a, b) => (oldestFirst ? 1 : -1) * ((a.submittedAt || 0) - (b.submittedAt || 0)));
}

function count(status, track) {
  return teams.filter((team) => team.status === status && (!track || team.track === track)).length;
}

function replaceTeam(team) {
  const index = teams.findIndex((t) => t.id === team.id);
  if (index >= 0) teams[index] = team; else teams.push(team);
}

async function load() {
  const data = await api('/api/admin?operation=overview');
  teams = data.teams;
  registration = data.registration;
  whatsappUrl = data.whatsappUrl || '';
}

// ---- Headline numbers ----------------------------------------------------------------------------------

function renderHeadline() {
  const verified = teams.filter((team) => team.status === 'confirmed').reduce((sum, team) => sum + (team.amount || 0), 0);
  headline.replaceChildren(
    element('div', {}, element('dt', {}, 'Registration'), element('dd', { class: registration.open ? 'is-open' : 'is-closed' }, registration.open ? 'Open' : 'Closed')),
    element('div', {}, element('dt', {}, 'To verify'), element('dd', {}, String(count('pending_verification')))),
    element('div', {}, element('dt', {}, 'Onboarded'), element('dd', {}, String(count('confirmed')))),
    element('div', {}, element('dt', {}, 'Verified fees'), element('dd', {}, rupees.format(verified))));
  headline.hidden = false;
}

// ---- Board (list of teams) -----------------------------------------------------------------------------

function registrationPanel() {
  const rejected = count('rejected');
  const panel = element('div', { class: 'control' },
    element('div', { class: 'control-copy' },
      element('p', { class: `chip ${registration.open ? 'onboarded' : 'closed'}` }, registration.open ? 'Registration open' : 'Registration closed'),
      element('p', {}, registration.open
        ? 'Teams can register, pay and resend a rejected payment.'
        : 'No new registrations, edits or payments. Payments already submitted can still be verified.'),
      !registration.ready && !registration.open ? element('p', { class: 'hint' }, 'Set qrImageUrl and payeeName in Firestore (publicConfig/payment) before opening.') : null));
  const controls = element('div', { class: 'control-actions' });
  if (registration.open) controls.append(button('Close registration', closeRegistration, 'action secondary'));
  else controls.append(button('Open registration', openRegistration, 'action secondary', { disabled: !registration.ready }));
  if (!registration.open && rejected) controls.append(button(`Remove rejected teams (${rejected})`, removeRejected, 'action danger'));
  panel.append(controls);
  return panel;
}

function whatsappPanel() {
  const input = element('input', {
    id: 'whatsapp-url', type: 'url', value: invitePanel.draft ?? whatsappUrl, autocomplete: 'off', spellcheck: 'false',
    placeholder: 'https://chat.whatsapp.com/…', 'aria-describedby': 'whatsapp-hint whatsapp-error',
  });
  const problem = element('span', { class: 'field-error', id: 'whatsapp-error', hidden: true });
  // Shown next to the form: the page-wide messages sit below the team list, out of sight from here.
  const saved = element('p', { class: 'whatsapp-saved', role: 'status' });
  const save = element('button', { type: 'submit', class: 'action secondary' }, 'Save link');
  const clearMessages = () => {
    input.removeAttribute('aria-invalid');
    problem.hidden = true;
    saved.textContent = '';
  };
  input.addEventListener('input', () => { invitePanel.draft = input.value; clearMessages(); });
  // The server checks the link, so its message is used instead of the browser's generic one.
  const form = element('form', { class: 'whatsapp-form', novalidate: true, onsubmit: async (event) => {
    event.preventDefault();
    if (busy) return;
    clearMessages();
    await run(async () => {
      try {
        const result = await post('/api/admin?operation=whatsapp', { url: input.value.trim() });
        whatsappUrl = result.whatsappUrl;
        invitePanel.draft = null;
        input.value = whatsappUrl;
        saved.textContent = whatsappUrl ? 'WhatsApp group link saved.' : 'WhatsApp group link removed.';
      } catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        input.setAttribute('aria-invalid', 'true');
        problem.textContent = errorText(error);
        problem.hidden = false;
      }
    });
    // Controls are disabled while saving, which drops the keyboard focus.
    (problem.hidden ? save : input).focus();
  } },
    element('div', { class: 'field' },
      element('label', { for: input.id }, 'WhatsApp group invite link'), input,
      element('span', { class: 'hint', id: 'whatsapp-hint' }, 'Teams see this link as soon as they submit payment details. Save an empty field to hide it.'), problem),
    save, saved);
  return element('details', { class: 'whatsapp-settings', open: invitePanel.open, ontoggle: (event) => { invitePanel.open = event.target.open; } },
    element('summary', {}, 'WhatsApp group'), form);
}

function stats() {
  const verified = (track) => teams.filter((t) => t.status === 'confirmed' && (!track || t.track === track)).reduce((s, t) => s + (t.amount || 0), 0);
  const split = (fn) => `CTF ${fn('ctf')} · Hackathon ${fn('hackathon')}`;
  const cell = (label, value, detail) => element('div', { class: 'stat' }, element('p', { class: 'stat-label' }, label), element('p', { class: 'stat-value' }, value), element('p', { class: 'stat-split' }, detail));
  return element('div', { class: 'stats' },
    cell('To verify', String(count('pending_verification')), split((t) => count('pending_verification', t))),
    cell('Onboarded', String(count('confirmed')), split((t) => count('confirmed', t))),
    cell('Rejected', String(count('rejected')), split((t) => count('rejected', t))),
    cell('Verified fees', rupees.format(verified()), split((t) => rupees.format(verified(t)))));
}

function toolbar() {
  const group = element('div', { class: 'tabs', role: 'group', 'aria-label': 'Show teams' });
  for (const [status, label] of tabs) {
    const total = status === 'all' ? teams.length : count(status);
    group.append(button([label, ' ', element('span', { class: 'tab-count' }, String(total))], () => { filter.status = status; renderBoard({ keep: 'tabs' }); },
      'tab', { 'aria-pressed': String(filter.status === status) }));
  }
  const track = element('select', { id: 'track-filter', 'aria-label': 'Track', onchange: (event) => { filter.track = event.target.value; renderBoard({ keep: 'track' }); } },
    element('option', { value: 'all' }, 'Both tracks'), element('option', { value: 'ctf' }, 'CTF'), element('option', { value: 'hackathon' }, 'Hackathon'));
  track.value = filter.track;
  const search = element('input', {
    id: 'team-search', type: 'search', placeholder: 'Search UTR, team, email…', 'aria-label': 'Search teams', autocomplete: 'off', spellcheck: 'false',
    oninput: (event) => { filter.query = event.target.value; renderList(); },
  });
  search.value = filter.query;
  return element('div', { class: 'toolbar' }, group,
    element('div', { class: 'filters' }, element('div', { class: 'field' }, track), element('div', { class: 'field search' }, search)),
    element('div', { class: 'exports' },
      element('span', { class: 'hint' }, 'Export shown teams'),
      button('Teams CSV', () => exportCsv('teams'), 'action secondary small'),
      button('Members CSV', () => exportCsv('members'), 'action secondary small'),
      button('Refresh', refresh, 'action link small')));
}

function row(team, list) {
  return element('li', {}, element('button', { type: 'button', class: 'row', onclick: () => openTeam(team.id, list.map((t) => t.id)) },
    element('span', { class: 'cell team' }, element('b', {}, team.teamName), element('span', { class: 'mono quiet' }, team.reference)),
    element('span', { class: 'cell' }, element('span', { class: 'cell-label' }, 'Track'), shortTrack(team.track)),
    element('span', { class: 'cell' }, element('span', { class: 'cell-label' }, 'Members'), String(team.teamSize)),
    element('span', { class: 'cell' }, element('span', { class: 'cell-label' }, 'Amount'), rupees.format(team.amount || 0)),
    element('span', { class: 'cell mono' }, element('span', { class: 'cell-label' }, 'UTR'), team.utr || '—'),
    element('span', { class: 'cell' }, element('span', { class: 'cell-label' }, 'Submitted'), when(team.submittedAt)),
    element('span', { class: 'cell state' }, chip(team.status))));
}

function renderList() {
  const holder = document.getElementById('team-list');
  if (!holder) return;
  const list = visible();
  const label = document.getElementById('list-count');
  if (label) label.textContent = `${list.length} team${list.length === 1 ? '' : 's'} shown`;
  if (!list.length) {
    const empty = filter.query || filter.track !== 'all' ? 'No teams match these filters.'
      : filter.status === 'pending_verification' ? 'No payments are waiting for verification.' : 'No teams here yet.';
    holder.replaceChildren(element('p', { class: 'empty' }, empty));
    return;
  }
  holder.replaceChildren(element('div', { class: 'row head', 'aria-hidden': 'true' },
    ...['Team', 'Track', 'Members', 'Amount', 'UTR', 'Submitted', 'Status'].map((name) => element('span', { class: 'cell' }, name))),
  element('ul', { class: 'rows', 'aria-label': 'Teams' }, ...list.map((team) => row(team, list))));
}

function renderBoard({ focus = false, keep } = {}) {
  const view = element('div', { class: 'view' },
    registrationPanel(), whatsappPanel(), stats(), toolbar(),
    element('p', { class: 'list-count', id: 'list-count', 'aria-live': 'polite' }),
    element('div', { id: 'team-list', class: 'team-list' }));
  board.replaceChildren(view);
  renderHeadline();
  renderList();
  if (keep === 'tabs') board.querySelector('.tab[aria-pressed="true"]')?.focus();
  else if (keep === 'track') document.getElementById('track-filter')?.focus();
  else if (focus) board.focus();
}

// ---- One team ------------------------------------------------------------------------------------------

function toBlobUrl(dataUrl) {
  const [, base64] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
}

async function screenshotFor(team) {
  const key = `${team.id}:${team.utr}`;
  if (!shots.has(key)) {
    shots.set(key, api(`/api/admin?operation=screenshot&id=${encodeURIComponent(team.id)}`)
      .then((data) => ({ ...data, url: toBlobUrl(data.image), image: undefined }))
      .catch((error) => { shots.delete(key); throw error; }));
  }
  return shots.get(key);
}

function screenshotPanel(team) {
  const frame = element('div', { class: 'proof-frame' }, element('p', { class: 'hint' }, 'Loading screenshot…'));
  screenshotFor(team).then((shot) => {
    const image = element('img', { src: shot.url, alt: `Payment screenshot from ${team.teamName}` });
    const open = element('button', { type: 'button', class: 'proof-open', 'aria-label': 'Enlarge payment screenshot', onclick: () => {
      viewer.querySelector('img').src = shot.url;
      viewer.querySelector('img').alt = `Payment screenshot from ${team.teamName}`;
      viewer.showModal();
    } }, image);
    const mismatch = shot.transactionReference && shot.transactionReference !== team.utr;
    frame.replaceChildren(open, element('p', { class: 'hint' }, `Uploaded by ${shot.uploadedBy || 'the team'} · ${when(shot.uploadedAt)} · Select to enlarge`));
    if (mismatch) frame.append(element('p', { class: 'field-error' }, `This screenshot was sent with UTR ${shot.transactionReference}.`));
  }, (error) => {
    frame.replaceChildren(element('p', { class: 'empty' }, error.status === 404 ? 'No screenshot on record for this team.' : 'The screenshot could not load.'));
    if (error.status !== 404) frame.append(button('Try again', () => { renderTeam(team.id); }, 'action link small'));
  });
  return frame;
}

function decision(team) {
  const box = element('div', { class: 'decide' });
  if (team.status === 'confirmed') {
    box.append(element('p', { class: 'hint' }, 'This team is onboarded. Its members see their full team page.'));
    return box;
  }
  const reasonField = element('div', { class: 'field reason-field', hidden: true },
    element('label', { for: 'reason' }, 'Reason the team will see'),
    element('textarea', { id: 'reason', rows: '3', maxlength: '300', 'aria-describedby': 'reason-hint reason-error' }),
    element('span', { class: 'hint', id: 'reason-hint' }, registration.open
      ? 'For example: UTR not found in our statement. The team can send a corrected UTR and screenshot.'
      : 'Registration is closed, so the team cannot send a new payment. They will be asked to contact you.'),
    element('span', { class: 'field-error', id: 'reason-error', hidden: true }));
  const buttons = element('div', { class: 'decide-actions' });
  const confirmButton = button(team.status === 'rejected' ? 'Confirm payment anyway' : 'Confirm payment', () => confirmTeam(team), team.status === 'rejected' ? 'action secondary' : 'action');
  if (team.status === 'pending_verification') {
    const startReject = button('Reject…', () => {
      reasonField.hidden = false;
      startReject.hidden = true;
      confirmButton.hidden = true;
      sendReject.hidden = false;
      cancelReject.hidden = false;
      document.getElementById('reason').focus();
    }, 'action secondary');
    const sendReject = button('Reject payment', () => rejectTeam(team), 'action danger-solid', { hidden: true });
    const cancelReject = button('Cancel', () => {
      reasonField.hidden = true;
      startReject.hidden = false;
      confirmButton.hidden = false;
      sendReject.hidden = true;
      cancelReject.hidden = true;
    }, 'action link', { hidden: true });
    buttons.append(confirmButton, startReject, sendReject, cancelReject);
  } else {
    buttons.append(confirmButton);
  }
  box.append(element('p', { class: 'section-label' }, 'Decision'),
    element('p', { class: 'hint' }, 'Compare the UTR and amount with the accounts statement before deciding.'),
    reasonField, buttons);
  return box;
}

function members(team) {
  const table = element('table', { class: 'members' },
    element('thead', {}, element('tr', {}, ...['Name', 'Email', 'Phone', 'College', 'Year', 'Degree', 'Department'].map((h) => element('th', { scope: 'col' }, h)))),
    element('tbody', {}, ...team.members.map((m, i) => element('tr', {},
      element('th', { scope: 'row' }, m.name, i === 0 ? element('span', { class: 'tag lead-tag' }, 'Leader') : null),
      element('td', {}, m.email), element('td', { class: 'mono' }, m.phone), element('td', {}, m.institution), element('td', {}, m.year),
      element('td', {}, m.degree === 'Other' ? m.degreeOther : m.degree), element('td', {}, m.department)))));
  return element('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Team members' }, table);
}

function renderTeam(id, focus = false) {
  const team = teams.find((t) => t.id === id);
  if (!team) { location.hash = ''; return; }
  const position = queue.indexOf(id);
  const previous = position > 0 ? queue[position - 1] : null;
  const next = position >= 0 && position < queue.length - 1 ? queue[position + 1] : null;
  const nav = element('div', { class: 'team-nav' },
    button('← All teams', () => { location.hash = ''; }, 'action link'),
    position >= 0 && queue.length > 1 ? element('span', { class: 'hint' }, `${position + 1} of ${queue.length}`) : null,
    element('span', { class: 'team-nav-end' },
      button('Previous', () => openTeam(previous, queue), 'action secondary small', { disabled: !previous }),
      button('Next', () => openTeam(next, queue), 'action secondary small', { disabled: !next })));
  const heading = element('h2', { tabindex: '-1' }, team.teamName);
  const statusRows = team.status === 'confirmed'
    ? [['Verified', `${when(team.verifiedAt)}${team.verifiedBy ? ` · ${team.verifiedBy}` : ''}`]]
    : team.status === 'rejected' ? [['Rejected', `${when(team.rejectedAt)}${team.rejectedBy ? ` · ${team.rejectedBy}` : ''}`]] : [];
  const details = element('div', { class: 'case-facts' },
    team.status === 'rejected' && team.rejectionReason ? element('p', { class: 'reason' }, element('b', {}, 'Reason given to the team'), team.rejectionReason) : null,
    facts([
      ['Expected amount', rupees.format(team.amount || 0), 'total'],
      ['UTR', team.utr || '—', 'utr'],
      ['Track', trackName(team.track)],
      ['Registration reference', team.reference, 'ref'],
      ['Members', String(team.teamSize)],
      ['Submitted', when(team.submittedAt)],
      ...statusRows,
    ]),
    decision(team));
  board.replaceChildren(element('div', { class: 'view team-view' },
    nav,
    element('p', { class: 'team-status' }, chip(team.status)),
    heading,
    element('div', { class: 'case' }, screenshotPanel(team), details),
    element('p', { class: 'section-label' }, `Team members · ${team.members.length}`),
    members(team),
    element('div', { class: 'danger-zone' },
      element('p', { class: 'hint' }, 'Removing a team deletes its registration, payment record and screenshot. Its members can then join another team.'),
      button('Remove team', () => removeTeam(team), 'action danger'))));
  renderHeadline();
  if (focus) heading.focus();
}

function openTeam(id, list) {
  if (!id) return;
  queue = list;
  success();
  message();
  if (location.hash === `#team=${id}`) renderTeam(id, true); else location.hash = `team=${id}`;
}

// Two sections share the desk: registrations (#, #team=…) and Hackathon problem statements (#ps…).
function showSection(name) {
  sections.hidden = false;
  for (const link of sections.querySelectorAll('a')) {
    if (link.dataset.section === name) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  const title = name === 'ps' ? 'Problem statements' : 'Registrations';
  pageTitle.firstChild.textContent = title;
  document.title = `${title} · Organisers · CyberFest 2027`;
}

function route(focus = true) {
  if (location.hash.startsWith('#ps')) {
    showSection('ps');
    routeProblems(focus).catch((error) => {
      if (error.status === 401) signOut();
      else if (error.status === 403) forbidden();
    });
    return;
  }
  showSection('registrations');
  const id = decodeURIComponent((location.hash.match(/^#team=(.+)$/) || [])[1] || '');
  if (id && teams.some((t) => t.id === id)) {
    if (!queue.includes(id)) queue = visible().map((t) => t.id);
    renderTeam(id, focus);
  } else {
    renderBoard({ focus });
  }
}

// ---- Actions -------------------------------------------------------------------------------------------

const errorText = (error) => (error.name === 'TimeoutError' || error instanceof TypeError
  ? 'Could not reach the server. Check your connection and try again.' : error.message);

async function run(work) {
  if (busy) return;
  busy = true;
  message();
  success();
  const controls = [...document.querySelectorAll('#board button, #board input, #board select, #board textarea')];
  const before = controls.map((control) => control.disabled);
  controls.forEach((control) => { control.disabled = true; });
  board.setAttribute('aria-busy', 'true');
  try { await work(); }
  catch (error) {
    if (error.status === 401) { await signOut(); return; }
    if (error.status === 403) { forbidden(); return; }
    message(errorText(error));
    if (error.fields?.reason) {
      const field = document.getElementById('reason-error');
      if (field) { field.textContent = error.fields.reason; field.hidden = false; document.getElementById('reason')?.focus(); }
    }
  } finally {
    busy = false;
    board.removeAttribute('aria-busy');
    controls.forEach((control, i) => { if (control.isConnected) control.disabled = before[i]; });
  }
}

// When another organiser changed or removed the team meanwhile, reload and show the latest state with the message.
async function act(path, body) {
  try { return await post(path, body); }
  catch (error) {
    if (error.status === 409 || error.status === 404) {
      await load().catch(() => {});
      route(false);
    }
    throw error;
  }
}

function confirmTeam(team) {
  run(async () => {
    const result = await act('/api/admin?operation=confirm', { id: team.id, status: team.status });
    replaceTeam(result.team);
    renderTeam(team.id, true);
    success(`${team.teamName} is onboarded. Its members now see their full team page.`);
  });
}

function rejectTeam(team) {
  const reason = (document.getElementById('reason')?.value || '').trim();
  if (reason.length < 3) {
    const error = document.getElementById('reason-error');
    error.textContent = 'Write a reason of 3–300 characters. The team will see it.';
    error.hidden = false;
    document.getElementById('reason').setAttribute('aria-invalid', 'true');
    document.getElementById('reason').focus();
    return;
  }
  run(async () => {
    const result = await act('/api/admin?operation=reject', { id: team.id, status: team.status, reason });
    replaceTeam(result.team);
    renderTeam(team.id, true);
    success(registration.open
      ? `The payment from ${team.teamName} was rejected. The team sees your reason and can send a corrected payment.`
      : `The payment from ${team.teamName} was rejected. The team sees your reason.`);
  });
}

function ask({ title, text, ok, danger = false, typed = '' }) {
  return new Promise((resolve) => {
    askDialog.querySelector('#ask-title').textContent = title;
    askDialog.querySelector('.ask-text').textContent = text;
    const okButton = askDialog.querySelector('.ask-ok');
    okButton.textContent = ok;
    okButton.className = `action ask-ok${danger ? ' danger-solid' : ''}`;
    const typedBox = askDialog.querySelector('.ask-typed');
    const input = askDialog.querySelector('#ask-input');
    typedBox.hidden = !typed;
    input.value = '';
    okButton.disabled = Boolean(typed);
    if (typed) {
      askDialog.querySelector('label[for="ask-input"]').textContent = `Type ${typed} to confirm`;
      input.oninput = () => { okButton.disabled = input.value.trim() !== typed.trim(); };
    }
    askDialog.returnValue = '';
    askDialog.onclose = () => resolve(askDialog.returnValue === 'ok');
    askDialog.showModal();
    (typed ? input : askDialog.querySelector('.action.secondary')).focus();
  });
}

async function removeTeam(team) {
  const yes = await ask({
    title: `Remove ${team.teamName}?`,
    text: 'This deletes the team, its payment record and its screenshot. Its members will be able to join another team. This cannot be undone.',
    ok: 'Remove team', danger: true, typed: team.teamName,
  });
  if (!yes) return;
  run(async () => {
    await act('/api/admin?operation=remove', { id: team.id });
    teams = teams.filter((t) => t.id !== team.id);
    queue = queue.filter((id) => id !== team.id);
    location.hash = '';
    renderBoard({ focus: true });
    success(`${team.teamName} was removed.`);
  });
}

async function closeRegistration() {
  const yes = await ask({
    title: 'Close registration?',
    text: 'Teams can no longer register, edit or pay, and rejected teams cannot send a new payment. Unfinished, unpaid registrations are deleted. You can still verify payments already submitted.',
    ok: 'Close registration', danger: true,
  });
  if (!yes) return;
  run(async () => {
    const result = await post('/api/admin?operation=registration', { open: false });
    registration = result.registration;
    renderBoard({ focus: true });
    success(`Registration is closed.${result.discarded ? ` ${result.discarded} unpaid draft${result.discarded === 1 ? ' was' : 's were'} deleted.` : ''}`);
  });
}

async function openRegistration() {
  const yes = await ask({ title: 'Open registration?', text: 'Teams will be able to register and pay, and rejected teams can send a corrected payment.', ok: 'Open registration' });
  if (!yes) return;
  run(async () => {
    const result = await post('/api/admin?operation=registration', { open: true });
    registration = result.registration;
    renderBoard({ focus: true });
    success('Registration is open.');
  });
}

async function removeRejected() {
  const total = count('rejected');
  const yes = await ask({
    title: `Remove ${total} rejected team${total === 1 ? '' : 's'}?`,
    text: 'Every team whose payment is still rejected is deleted with its payment record and screenshot. Their members are freed. This cannot be undone.',
    ok: 'Remove rejected teams', danger: true, typed: 'REMOVE',
  });
  if (!yes) return;
  run(async () => {
    const result = await post('/api/admin?operation=removeRejected', {});
    await load();
    renderBoard({ focus: true });
    success(`${result.removed} rejected team${result.removed === 1 ? ' was' : 's were'} removed.`);
  });
}

function refresh() {
  run(async () => {
    await load();
    route(false);
    success('Updated.');
  });
}

// ---- CSV -----------------------------------------------------------------------------------------------

// Escaping, formula protection and the download itself live in /organiser/csv.js.
function exportCsv(kind) {
  const list = visible();
  if (!list.length) { message('There are no teams in this list to export.'); return; }
  const rows = kind === 'teams'
    ? [['Reference', 'Team name', 'Track', 'Status', 'Members', 'Amount', 'UTR', 'Submitted', 'Verified', 'Verified by', 'Rejection reason',
      'Leader name', 'Leader email', 'Leader phone'],
    ...list.map((t) => [t.reference, t.teamName, trackName(t.track), statusLabel[t.status] || t.status, t.teamSize, t.amount, asText(t.utr),
      isoTime(t.submittedAt), isoTime(t.verifiedAt), t.verifiedBy, t.rejectionReason, t.members[0]?.name, t.members[0]?.email, asText(t.members[0]?.phone)])]
    : [['Reference', 'Team name', 'Track', 'Status', 'Role', 'Name', 'Email', 'Phone', 'College', 'Year', 'Degree', 'Department'],
      ...list.flatMap((t) => t.members.map((m, i) => [t.reference, t.teamName, trackName(t.track), statusLabel[t.status] || t.status,
        i === 0 ? 'Leader' : 'Member', m.name, m.email, asText(m.phone), m.institution, m.year, m.degree === 'Other' ? m.degreeOther : m.degree, m.department]))];
  const scope = filter.status === 'all' ? 'all' : (statusLabel[filter.status] || '').toLowerCase().replace(/\s+/g, '-');
  downloadCsv(rows, `cyberfest-${kind}-${scope}${filter.track === 'all' ? '' : `-${filter.track}`}-${new Date().toISOString().slice(0, 10)}.csv`);
  success(`Downloaded ${kind === 'teams' ? `${list.length} team${list.length === 1 ? '' : 's'}` : `${rows.length - 1} member${rows.length === 2 ? '' : 's'}`}.`);
}

// ---- Start ---------------------------------------------------------------------------------------------

function forbidden() {
  headline.hidden = true;
  sections.hidden = true;
  board.replaceChildren(element('div', { class: 'view' },
    element('h2', { tabindex: '-1' }, 'This page is for organisers.'),
    element('p', { class: 'lead' }, `${user?.email || 'This account'} is not on the organiser list. If you are on a team, open your team page.`),
    element('div', { class: 'actions' },
      element('a', { class: 'action', href: '/dashboard/' }, 'Go to your team page', element('span', { class: 'arrow', 'aria-hidden': 'true' }, '→')),
      button('Use another account', () => signOut(), 'action secondary'))));
}

function showAccount(organiser = false) {
  account.hidden = !user;
  if (!user) return;
  account.replaceChildren('Signed in as ', element('b', {}, user.email), organiser ? element('span', { class: 'tag' }, 'Organiser') : null,
    button('Sign out', () => { if (!busy) signOut(); }, 'action link'));
}

async function start() {
  try {
    await load();
    showAccount(true);
    route(false);
  } catch (error) {
    if (error.status === 401) { await signOut(); return; }
    if (error.status === 403) { forbidden(); return; }
    board.replaceChildren(element('div', { class: 'view' },
      element('h2', {}, 'We could not load registrations.'),
      element('p', { class: 'lead' }, 'Check your connection, then try again.'),
      element('div', { class: 'actions' }, button('Try again', () => run(start)))));
    message(error.message);
  }
}

initProblems({ board, element, button, run, ask, message, success, api, post, when, facts, currentUser: () => user });

// The skip link moves focus only: changing the hash would switch sections.
document.querySelector('.skip')?.addEventListener('click', (event) => { event.preventDefault(); board.focus(); });
window.addEventListener('hashchange', () => { if (teams.length || registration) route(true); });
viewer.addEventListener('click', (event) => { if (event.target === viewer) viewer.close(); });

onUser((signedIn) => {
  user = signedIn;
  showAccount();
  if (!user) { clearMoveDraft(); location.replace('/login/'); return; }
  start();
});
