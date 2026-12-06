// Small DOM helpers shared by /login/, /dashboard/ and /admin/. All text goes in via textContent.

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else node.setAttribute(name, value);
  }
  for (const child of children.flat()) if (child != null && child !== false) node.append(child);
  return node;
}

export const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function when(ts) {
  const d = ts?.toDate ? ts.toDate() : ts instanceof Date ? ts : null;
  return d ? dateFmt.format(d) : '—';
}

export const TRACKS = { ctf: { name: 'CTF', long: 'Capture The Flag', wing: 'L', side: 'Left wing' }, hackathon: { name: 'Hackathon', long: 'Hackathon', wing: 'R', side: 'Right wing' } };

// Participant-facing status copy. `lit` = feathers lit on the team's wing (of 6).
export const STATUS = {
  awaiting_payment: { label: 'Awaiting payment', lit: 2, tone: 'paper' },
  pending_verification: { label: 'Pending review', lit: 4, tone: 'cyan' },
  confirmed: { label: 'Confirmed', lit: 6, tone: 'ok' },
  needs_correction: { label: 'Needs correction', lit: 4, tone: 'error', error: true },
  cancelled: { label: 'Cancelled', lit: 0, tone: 'quiet' },
};

// The emblem, built from the real feather artwork (positions match src/Main.js setupPieces).
const PIECES = {
  L1: [88, 0, 282, 331], L2: [344, 211, 244, 286], L3: [194, 299, 278, 177], L4: [533, 209, 311, 378],
  L5: [203, 459, 465, 214], L6: [378, 563, 509, 300],
  R1: [1406, 15, 312, 324], R2: [1186, 31, 249, 465], R3: [1305, 300, 390, 169], R4: [927, 176, 316, 411],
  R5: [1105, 457, 486, 233], R6: [887, 563, 403, 284],
  CT: [711, 69, 337, 521], CB: [721, 595, 370, 292],
};
const SETS = { full: Object.keys(PIECES), L: ['L6', 'L4', 'L5', 'L2', 'L3', 'L1'], R: ['R6', 'R4', 'R5', 'R2', 'R3', 'R1'] };

export function bird(set = 'full', { tone, lit = -1, error = false, className = '' } = {}) {
  const ids = SETS[set];
  const boxes = ids.map((id) => PIECES[id]);
  const x0 = Math.min(...boxes.map((b) => b[0])), y0 = Math.min(...boxes.map((b) => b[1]));
  const w = Math.max(...boxes.map((b) => b[0] + b[2])) - x0, h = Math.max(...boxes.map((b) => b[1] + b[3])) - y0;
  const node = el('div', { class: `bird ${className}`.trim(), 'aria-hidden': 'true', 'data-tone': tone });
  node.style.aspectRatio = `${w} / ${h}`;
  ids.forEach((id, i) => {
    const [x, y, bw, bh] = PIECES[id];
    const f = el('i');
    f.style.cssText = `left:${(x - x0) / w * 100}%;top:${(y - y0) / h * 100}%;width:${bw / w * 100}%;height:${bh / h * 100}%;--m:url(/assets/f-${id}.webp)`;
    if (lit >= 0 && i < lit) f.className = error && i === lit - 1 ? 'err' : 'lit';
    node.append(f);
  });
  return node;
}

export function notice(target, text, tone = 'error') {
  target.textContent = text || '';
  target.hidden = !text;
  target.dataset.tone = tone;
}

// Run an async action with the button disabled and a busy label; returns the action's result.
export async function busy(button, label, work) {
  const original = button.textContent;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  if (label) button.textContent = label;
  try { return await work(); }
  finally { button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = original; }
}

export function friendly(error) {
  const code = error?.code || '';
  const map = {
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/wrong-password': 'Email or password is incorrect.',
    'auth/user-not-found': 'Email or password is incorrect.',
    'auth/email-already-in-use': 'An account already exists for this email. Sign in instead.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/weak-password': 'Use at least 8 characters for your password.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/network-request-failed': 'Could not reach sign-in. Check your connection and try again.',
    'auth/user-disabled': 'This account has been disabled. Contact the organisers.',
    'permission-denied': 'That action isn\'t allowed for your account.',
    unavailable: 'Could not reach the server. Check your connection and try again.',
    'deadline-exceeded': 'The server took too long to respond. Try again.',
  };
  return map[code] || 'Something went wrong. Try again, or contact the organisers if it keeps happening.';
}

export function brand(href = '/') {
  return el('a', { class: 'brand', href, 'aria-label': 'CyberFest 2027 home' }, el('span', { class: 'mk', 'aria-hidden': 'true' }), 'CyberFest ', el('b', {}, '2027'));
}

// Show the page once access is settled; nothing private is in the DOM before this.
export function reveal(main) {
  document.body.dataset.state = 'ready';
  document.getElementById('loading')?.remove();
  main.hidden = false;
  const foot = document.getElementById('foot');
  if (foot) foot.hidden = false;
}

export function fatal(main, title, text, action) {
  document.body.dataset.state = 'ready';
  document.getElementById('loading')?.remove();
  main.replaceChildren(el('section', { class: 'empty-state' }, el('h1', { class: 'cc-h sm' }, title), el('p', { class: 'lede' }, text), action || ''));
  main.hidden = false;
}

export function unconfigured(main) {
  fatal(main, 'Sign-in isn\'t available yet.', 'The CyberFest portal opens soon. Registration and team details will be here.',
    el('a', { class: 'btn ghost', href: '/' }, 'Back to site'));
}
