import { doc, getDoc, getDocs, setDoc, collection, query, where, writeBatch, serverTimestamp } from '/vendor/firebase.js';
import { db, isLocal } from '/portal/firebase.js';
import { requireSession, watchSession, logOut, signInAgain } from '/portal/session.js';
import { el, bird, rupees, when, busy, friendly, notice, reveal, fatal, unconfigured, TRACKS, STATUS } from '/portal/ui.js';
import { isPaymentUtr, paymentUtrError, paymentUtrLength } from '/registration/rules.js';

const main = document.getElementById('main');
let session;
let lastLoad = 0;
let signedOut = false;

function copy(team, isLead, paymentOpen) {
  const amount = rupees.format(team.amount);
  switch (team.status) {
    case 'awaiting_payment': return {
      sentence: `Pay ${amount} to hold your place.`,
      detail: !isLead ? 'Your team lead completes the payment for the whole team.'
        : paymentOpen ? 'Scan the QR, pay the exact amount in one transaction, then enter the 12-digit UTR from your payment app.'
        : 'Your team is saved. Payment is paused right now; come back to this page once organisers open it.',
    };
    case 'pending_verification': return {
      sentence: 'Payment under review.',
      detail: `Organisers are matching UTR ${team.utr} against the receiving account. Nothing to do; this page updates when they finish.`,
    };
    case 'confirmed': return { sentence: 'You’re in.', detail: 'Payment verified by the organisers. See you at CBIT, Hyderabad on 29 January 2027.' };
    case 'needs_correction': return {
      sentence: 'Check your payment reference.',
      detail: (team.correctionNote ? `Organiser note: “${team.correctionNote}” ` : '') + (isLead ? 'Enter the correct UTR below, or contact the organisers.' : 'Your team lead needs to update the payment reference.'),
    };
    default: return { sentence: 'This registration was cancelled.', detail: 'Contact the organisers if this is unexpected.' };
  }
}

async function load() {
  lastLoad = Date.now();
  const profile = (await getDoc(doc(db, 'users', session.user.uid))).data();
  if (!profile?.teamId) return noTeam();
  const [teamSnap, configSnap] = await Promise.all([getDoc(doc(db, 'teams', profile.teamId)), getDoc(doc(db, 'publicConfig', 'portal'))]);
  if (!teamSnap.exists()) return noTeam();
  const team = { id: teamSnap.id, ...teamSnap.data() };
  const config = configSnap.exists() ? configSnap.data() : {};
  const isLead = team.leadUid === session.user.uid;
  const contact = isLead ? (await getDoc(doc(db, 'teams', team.id, 'private', 'contact'))).data() : null;
  if (isLead && contact) repairInvites(team, contact);
  let release = null;
  if (team.track === 'hackathon' && config.currentRelease) release = await readRelease(config.currentRelease);
  if (signedOut) return;
  renderTeam(team, { isLead, contact, config, release });
}

// A release is a manifest (psIds) with one document per statement; older releases carry an `items` array.
// Missing or unreadable statements come back as null and render as a placeholder.
async function readRelease(id) {
  const snap = await getDoc(doc(db, 'psReleases', id));
  if (!snap.exists()) return null;
  const d = snap.data();
  if (Array.isArray(d.items)) return d;
  const ids = Array.isArray(d.psIds) ? d.psIds : [];
  const items = await Promise.all(ids.map((ps) => getDoc(doc(db, 'psReleases', id, 'items', String(ps))).then((x) => (x.exists() ? x.data() : null)).catch(() => null)));
  return { ...d, items };
}

// Invites are written right after the team. If that second step was interrupted, recreate missing ones.
async function repairInvites(team, contact) {
  for (let i = 1; i < team.teamSize; i++) {
    if (team.links?.[i]) continue;
    const ref = doc(db, 'invites', `${team.id}_${i}`);
    try {
      if (!(await getDoc(ref)).exists()) await setDoc(ref, { teamId: team.id, slot: String(i), email: contact.members[i].email, teamName: team.name });
    } catch { /* retried on next visit */ }
  }
}

function renderTeam(team, { isLead, contact, config, release }) {
  const track = TRACKS[team.track];
  const status = STATUS[team.status] || STATUS.cancelled;
  const text = copy(team, isLead, Boolean(config.paymentEnabled));
  const wing = bird(track.wing, { tone: 'dim', lit: status.lit, error: status.error, className: 'wing' });
  if (team.status === 'confirmed') wing.dataset.done = '';

  const hero = el('section', { class: 'hero', 'aria-labelledby': 'team-name' },
    el('div', {},
      el('p', { class: 'label' }, `${track.side} · ${track.long} · ${team.reference}`),
      el('h1', { class: 'cc-h', id: 'team-name', tabindex: '-1' }, team.name),
      el('p', { class: 'state', 'data-tone': status.tone }, el('span', { class: 'pill' }, status.label), el('span', {}, text.sentence)),
      el('p', { class: 'lede' }, text.detail)),
    wing);

  const cols = el('div', { class: 'cols' }, paymentSection(team, isLead, config), rosterSection(team, isLead, contact),
    team.track === 'hackathon' ? statementsSection(release) : ctfSection());
  main.replaceChildren(hero, cols);
}

function paymentSection(team, isLead, config) {
  const section = el('section', { id: 'payment', 'aria-labelledby': 'payment-title' }, el('h2', { id: 'payment-title' }, 'Payment'));
  section.append(el('dl', { class: 'kv' },
    el('div', {}, el('dt', {}, 'Expected'), el('dd', {}, rupees.format(team.amount), el('small', {}, `${team.teamSize} × ₹500`))),
    el('div', {}, el('dt', {}, 'Status'), el('dd', {}, STATUS[team.status]?.label || team.status)),
    el('div', {}, el('dt', {}, 'UTR'), el('dd', { class: 'mono' }, team.utr || 'Not submitted')),
    team.paymentReportedAt ? el('div', {}, el('dt', {}, 'Reported'), el('dd', {}, when(team.paymentReportedAt))) : null));

  // Acknowledgement: a submitted UTR is only a claim. Organisers confirm it by hand against the receiving account.
  if (team.status === 'pending_verification') {
    section.append(el('div', { class: 'notice ack', 'data-tone': 'info', role: 'status', id: 'payment-ack' },
      el('b', {}, 'Payment reference received.'),
      el('span', {}, `Registration reference: `, el('span', { class: 'mono' }, team.reference)),
      el('span', {}, `UTR: `, el('span', { class: 'mono' }, team.utr)),
      el('span', {}, 'Your place is not confirmed yet. Organisers check every UTR and amount against the receiving account by hand; this page shows “Confirmed” once they have. Keep your registration reference for any query.')));
  }

  const canPay = isLead && ['awaiting_payment', 'needs_correction'].includes(team.status);
  if (!canPay) return section;
  if (!config.paymentEnabled) {
    section.append(el('p', { class: 'notice', 'data-tone': 'info', style: 'margin-top:18px' }, 'Payment is paused right now. Your team is saved; come back to this page to pay once organisers open payment.'),
      isLocal ? el('p', { class: 'hint', style: 'margin-top:10px' }, 'Local demo: payment is off in publicConfig/portal. See README → “Enable local test payments”.') : null);
    return section;
  }
  const qrSrc = isLocal ? '/assets/registration-test-qr.svg' : '/assets/registration-qr.jpg';
  const input = el('input', { id: 'utr', class: 'utr', inputmode: 'numeric', autocomplete: 'off', maxlength: String(paymentUtrLength), required: true, 'aria-describedby': 'utr-hint' });
  const box = el('p', { class: 'notice', role: 'alert', hidden: true });
  const submit = el('button', { class: 'btn solid', type: 'submit' }, team.status === 'needs_correction' ? 'Submit corrected UTR' : 'Submit payment reference');
  const form = el('form', { class: 'pay-form', novalidate: true },
    el('p', { style: 'margin:0' }, `Pay ${rupees.format(team.amount)} to ${config.payeeName || 'the organisers'} in one transaction, then enter the UTR. Organisers verify it by hand before your place is confirmed.`),
    el('div', { class: 'field' }, el('label', { for: 'utr' }, 'Transaction reference (UTR)'), input,
      el('span', { class: 'hint', id: 'utr-hint' }, 'Exactly 12 digits, from your payment app.')),
    box, submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const utr = input.value.trim();
    if (!isPaymentUtr(utr)) { input.setAttribute('aria-invalid', 'true'); notice(box, paymentUtrError); input.focus(); return; }
    input.removeAttribute('aria-invalid');
    busy(submit, 'Submitting…', () => reportPayment(team, utr, box));
  });
  // Static asset only (no Storage). Local emulator pages get a test QR that must never be paid.
  const qrError = el('p', { class: 'notice', 'data-tone': 'error', role: 'alert', hidden: true });
  const qr = el('img', { class: isLocal ? 'qr' : 'qr wide', src: qrSrc, width: isLocal ? '200' : '740', height: isLocal ? '200' : '393', alt: isLocal ? 'Test payment QR code — do not pay' : `UPI payment QR code for ${config.payeeName || 'the organisers'}` });
  qr.addEventListener('error', () => notice(qrError, 'The payment QR couldn’t load. Reload the page, or contact the organisers.'));
  section.append(el('div', { class: 'pay' },
    el('figure', { class: 'qr-box' },
      isLocal ? el('p', { class: 'notice test-qr', 'data-tone': 'error' }, 'Test QR — do not pay') : null,
      el('a', { href: qrSrc, target: '_blank', rel: 'noopener', 'aria-label': 'Open the payment QR in a new tab' }, qr),
      qrError),
    form));
  return section;
}

async function reportPayment(team, utr, box) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'teams', team.id), { status: 'pending_verification', utr, paymentVersion: (team.paymentVersion || 0) + 1, paymentReportedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'utrs', utr), { teamId: team.id, at: serverTimestamp() });
  try {
    await batch.commit();
  } catch (error) {
    // A lost response may hide a successful write: check before reporting failure.
    const now = (await getDoc(doc(db, 'teams', team.id)).catch(() => null))?.data();
    if (!(now?.status === 'pending_verification' && now.utr === utr)) {
      // Payment may have been paused, or the team changed, since this page loaded.
      const cfg = (await getDoc(doc(db, 'publicConfig', 'portal')).catch(() => null))?.data();
      notice(box, error?.code !== 'permission-denied' ? friendly(error)
        : cfg && !cfg.paymentEnabled ? 'Payment is paused right now. Try again later.'
        : now && (now.status !== team.status || (now.paymentVersion || 0) !== (team.paymentVersion || 0)) ? 'Your team record changed. Reload the page and try again.'
        : 'This UTR is already on record. Check the 12 digits, or contact the organisers if you paid once for this team.');
      return;
    }
  }
  await load();
  const ack = document.getElementById('payment-ack');
  if (ack) { ack.tabIndex = -1; ack.scrollIntoView({ block: 'center' }); ack.focus(); } else document.getElementById('team-name')?.focus();
}

function rosterSection(team, isLead, contact) {
  const list = el('ol', { class: 'roster' });
  team.roster.forEach((name, i) => {
    const linked = Boolean(team.links?.[i]);
    const tag = i === 0 ? 'Lead' : linked ? 'Linked' : 'Not linked';
    const email = contact?.members?.[i]?.email;
    list.append(el('li', {}, el('b', {}, name), el('span', { class: `tag${linked ? '' : ' dim'}` }, tag),
      isLead && email ? el('span', { class: 'sub' }, !linked && i > 0 ? `Ask them to create an account with ${email}` : email) : null));
  });
  return el('section', { 'aria-labelledby': 'team-title' }, el('h2', { id: 'team-title' }, `Team · ${team.teamSize} member${team.teamSize === 1 ? '' : 's'}`), list,
    isLead ? null : el('p', { class: 'hint', style: 'margin-top:14px' }, 'Your team lead manages registration and payment.'));
}

function statementsSection(release) {
  const section = el('section', { 'aria-labelledby': 'ps-title' }, el('h2', { id: 'ps-title' }, 'Problem statements'));
  if (!release) {
    section.append(el('p', { class: 'empty' }, 'Not released yet.'),
      el('p', { class: 'muted', style: 'margin:0' }, 'Organisers release all Hackathon problem statements together. They’ll appear here as soon as they do.'));
    return section;
  }
  section.append(el('p', { class: 'hint', style: 'margin:0 0 6px' }, `Released ${when(release.releasedAt)}`));
  const list = el('ul', { class: 'ps' });
  // A malformed entry shows a placeholder instead of breaking the whole dashboard.
  for (const p of Array.isArray(release.items) ? release.items : []) {
    const ok = p && typeof p === 'object' && ['psId', 'title', 'category', 'description'].every((k) => typeof p[k] === 'string');
    if (!ok) { list.append(el('li', {}, el('p', { class: 'muted' }, 'This statement could not be displayed. Contact the organisers.'))); continue; }
    list.append(el('li', {}, el('details', {},
      el('summary', {}, el('span', { class: 'mono' }, p.psId), el('b', {}, p.title), el('span', {}, p.category)),
      el('div', { class: 'ps-body' }, el('p', {}, p.description),
        typeof p.requirements === 'string' && p.requirements ? [el('h3', {}, 'Requirements'), el('p', {}, p.requirements)] : null,
        typeof p.deliverables === 'string' && p.deliverables ? [el('h3', {}, 'Deliverables'), el('p', {}, p.deliverables)] : null))));
  }
  section.append(list);
  return section;
}

function ctfSection() {
  return el('section', { 'aria-labelledby': 'ctf-title' }, el('h2', { id: 'ctf-title' }, 'CTF'),
    el('p', { class: 'empty' }, 'Nothing to do yet.'),
    el('p', { class: 'muted', style: 'margin:0' }, 'Event details for CTF teams will appear on this page.'));
}

async function noTeam() {
  const invites = (await getDocs(query(collection(db, 'invites'), where('email', '==', session.email)))).docs.map((d) => d.data());
  const wrap = el('section', { class: 'empty-state', 'aria-labelledby': 'none-title' });
  if (invites.length) {
    wrap.append(el('p', { class: 'label' }, 'Invitation'), el('h1', { class: 'cc-h sm', id: 'none-title', tabindex: '-1' }, 'Join your team.'),
      el('p', { class: 'lede' }, `Your team lead added ${session.email} to a team. Joining links this account so you can see your team.`));
    for (const invite of invites) {
      const box = el('p', { class: 'notice', role: 'alert', hidden: true });
      const join = el('button', { class: 'btn solid', type: 'button' }, 'Join team');
      join.addEventListener('click', () => busy(join, 'Joining…', async () => {
        const batch = writeBatch(db);
        batch.update(doc(db, 'teams', invite.teamId), { [`links.${invite.slot}`]: session.user.uid, updatedAt: serverTimestamp() });
        batch.update(doc(db, 'users', session.user.uid), { teamId: invite.teamId });
        try { await batch.commit(); await load(); }
        catch (error) { notice(box, error?.code === 'permission-denied' ? 'This invitation can’t be used. You may already be on a team, or the team changed. Contact your team lead.' : friendly(error)); }
      }));
      wrap.append(el('div', { class: 'invite' }, el('span', { class: 'label', style: 'margin:0' }, `Member ${Number(invite.slot) + 1}`), el('b', {}, invite.teamName), box, el('div', {}, join)));
    }
  } else {
    wrap.append(el('p', { class: 'label' }, session.email), el('h1', { class: 'cc-h sm', id: 'none-title', tabindex: '-1' }, 'No team yet.'),
      el('p', { class: 'lede' }, 'Register a CTF or Hackathon team and you’ll lead it from here. If a teammate is registering, ask them to add you with this exact email address.'),
      el('a', { class: 'btn solid big', href: '/registration/' }, 'Register a team'));
  }
  main.replaceChildren(wrap);
}

(async () => {
  try {
    session = await requireSession('participant');
    if (!session) return;
    if (session.state === 'unconfigured') return unconfigured(main);
    watchSession(session, () => {
      signedOut = true;
      main.replaceChildren();
      document.querySelectorAll('button, input, textarea, select').forEach((c) => { c.disabled = true; });
      document.getElementById('who').textContent = '';
    });
    document.getElementById('who').textContent = session.email;
    const out = document.getElementById('sign-out');
    out.hidden = false;
    out.addEventListener('click', logOut);
    await load();
    reveal(main);
    // Arriving from registration (/dashboard/#payment): the section only exists after render, so scroll now.
    if (location.hash === '#payment') document.getElementById('payment')?.scrollIntoView({ block: 'start' });
  } catch (error) {
    fatal(main, 'Couldn’t load your team.', friendly(error), el('div', { class: 'sheet-actions' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => location.reload() }, 'Try again'), el('button', { class: 'btn ghost', type: 'button', onclick: signInAgain }, 'Sign in again')));
  }
})();

// Coming back from a payment app or another tab: refresh quietly.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !signedOut && session?.state === 'ready' && Date.now() - lastLoad > 5000) load().catch(() => {});
});
