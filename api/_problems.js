// Hackathon themes and problem statements (PS), shared by /api/problems (teams) and /api/admin (organisers).
//
// Firestore collections (browsers have no access; only this server reads and writes them):
//   psThemes/{themeId}         One theme with its problem statements.
//     draft       { name, description, order, statements: [{ id, title, description, requirements, deliverables, order }] }
//                 What organisers edit. Never sent to teams.
//     published   The same shape, copied from draft by an explicit "Publish". The only content teams can see,
//                 and only while released is true. null until the first publish.
//     publishedRevision  Goes up by one on every publish. A team's choice carries the revision it read.
//     released    Teams can read the published theme.        selectionOpen  Leaders can choose (needs released).
//     allowChanges  While selection is open, a leader may change the team's choice.
//     capacity    Teams the WHOLE theme may take, across all of its PS. There is no per-PS limit.
//     occupied    Teams that chose any PS in this theme. counts { psId: teams } splits it per PS.
//                 Both change only inside the transactions below, together with psAllocations.
//     version     Goes up on every organiser change, so two organisers cannot overwrite each other.
//   psAllocations/{teamId}     A team's one choice across all themes: { themeId, psId, ... }. teamId = registration id.
//   psActivity/{auto}          Append-only log of every change in this module, written only by the server.
import { FieldValue } from 'firebase-admin/firestore';
import { memberRef, registrationRef } from './_team.js';

export const themesRef = (db) => db.collection('psThemes');
export const themeRef = (db, id) => themesRef(db).doc(id);
export const allocationRef = (db, teamId) => db.collection('psAllocations').doc(teamId);
export const activityRef = (db) => db.collection('psActivity');

export const limits = Object.freeze({
  themeName: [3, 80], themeDescription: [0, 2000], psTitle: [3, 140], psDescription: [10, 6000],
  requirements: [0, 4000], deliverables: [0, 4000], statements: 40, capacity: [0, 1000], order: [0, 999], reason: [3, 300],
  themeContentBytes: 400 * 1024,
});
export const psIdPattern = /^[A-Z0-9][A-Z0-9-]{0,23}$/;
const docId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const millis = (value) => value?.toMillis?.() ?? null;
const notAvailable = 'This problem statement is not available. Refresh the page.';

// ---- Cleaning and validation ---------------------------------------------------------------------------

// Plain text only: newlines are kept in long fields, control characters are dropped. Text is always shown with
// textContent in the browser, never as HTML.
// Control characters, plus the Unicode line and paragraph separators.
const CONTROL = new RegExp('[\x00-\x08\x0B\x0C\x0E-\x1F\x7F' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');
function clean(value, multiline) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n').replace(CONTROL, '');
  if (!multiline) return text.replace(/\s+/g, ' ').trim();
  return text.split('\n').map((line) => line.replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function lengthError(value, [min, max], label) {
  if (value.length < min) return min <= 1 ? `Enter the ${label}.` : `Use at least ${min} characters for the ${label}.`;
  if (value.length > max) return `Use at most ${max} characters for the ${label}.`;
  return null;
}

const whole = (value, [min, max]) => Number.isInteger(value) && value >= min && value <= max;

export function validateTheme(input = {}) {
  const value = {
    name: clean(input.name), description: clean(input.description, true),
    order: input.order === undefined || input.order === '' ? 0 : Number(input.order), capacity: Number(input.capacity),
  };
  const errors = {};
  const name = lengthError(value.name, limits.themeName, 'theme name');
  if (name) errors.name = name;
  const description = lengthError(value.description, limits.themeDescription, 'description');
  if (description) errors.description = description;
  if (!whole(value.order, limits.order)) errors.order = `Use a whole number from ${limits.order[0]} to ${limits.order[1]}.`;
  if (!whole(value.capacity, limits.capacity)) errors.capacity = `Use a whole number of teams from ${limits.capacity[0]} to ${limits.capacity[1]}.`;
  return { errors, value };
}

export function validateStatement(input = {}) {
  const value = {
    id: clean(input.id).toUpperCase(), title: clean(input.title), description: clean(input.description, true),
    requirements: clean(input.requirements, true), deliverables: clean(input.deliverables, true),
    order: input.order === undefined || input.order === '' ? 0 : Number(input.order),
  };
  const errors = {};
  if (!psIdPattern.test(value.id)) errors.id = 'Use 1–24 letters, digits or dashes for the ID, for example AIS-01.';
  for (const [field, range, label] of [['title', limits.psTitle, 'title'], ['description', limits.psDescription, 'description'],
    ['requirements', limits.requirements, 'requirements'], ['deliverables', limits.deliverables, 'deliverables']]) {
    const error = lengthError(value[field], range, label);
    if (error) errors[field] = error;
  }
  if (!whole(value.order, limits.order)) errors.order = `Use a whole number from ${limits.order[0]} to ${limits.order[1]}.`;
  return { errors, value };
}

export function cleanReason(value) {
  const reason = clean(value);
  return reason.length >= limits.reason[0] && reason.length <= limits.reason[1] ? reason : null;
}

// Rebuilds content in a fixed key order, so draft and published can be compared and copied exactly.
const statementOf = (s) => ({ id: s.id, title: s.title, description: s.description, requirements: s.requirements || '', deliverables: s.deliverables || '', order: s.order || 0 });
const byOrder = (a, b) => (a.order - b.order) || String(a.id ?? a.name).localeCompare(String(b.id ?? b.name));
export function contentOf(content) {
  if (!content) return null;
  return {
    name: content.name, description: content.description || '', order: content.order || 0,
    statements: (Array.isArray(content.statements) ? content.statements : []).map(statementOf).sort(byOrder),
  };
}
const sameContent = (a, b) => JSON.stringify(contentOf(a)) === JSON.stringify(contentOf(b));
// Draft and published content share a Firestore document (1 MiB maximum). Bound each copy to 400 KiB
// in UTF-8 JSON, leaving room for field names, counters, timestamps and other document metadata.
const contentBytes = (content) => Buffer.byteLength(JSON.stringify(contentOf(content)), 'utf8');
const contentTooLarge = () => [400, {
  error: 'This theme is too large. Shorten its problem statements or split them into another theme. Each version must fit within 400 KiB, including text and structure.',
}];
const counted = (counts) => Object.fromEntries(Object.entries(counts || {}).filter(([, n]) => n > 0));

// ---- Who may take part -----------------------------------------------------------------------------------

// Reads with db.getAll outside a transaction and tx.getAll inside one.
const reader = (db, tx) => (refs) => (tx ? tx.getAll(...refs) : db.getAll(...refs));

// The signed-in person's team, if it is a confirmed Hackathon team. Content is never part of a refusal.
async function eligibility(db, user, tx) {
  const read = reader(db, tx);
  const refuse = (error, state = 'not-eligible') => ({ refused: [403, { error, state }] });
  const [member] = await read([memberRef(db, user.email)]);
  if (!member.exists || member.data().status !== 'registered') return refuse('Problem statements are for registered Hackathon teams.');
  const teamId = member.data().registrationId;
  const [teamSnap] = await read([registrationRef(db, teamId)]);
  const team = teamSnap.exists ? teamSnap.data() : null;
  if (!team || !Array.isArray(team.memberEmails) || !team.memberEmails.includes(user.email)) return refuse('Problem statements are for registered Hackathon teams.');
  if (team.track !== 'hackathon') return refuse('Problem statements are only for Hackathon teams.');
  if (team.status !== 'confirmed') return refuse('Problem statements open to your team once its payment is verified.', 'not-confirmed');
  return { teamId, team, leader: team.leaderUid === user.uid && team.memberEmails[0] === user.email };
}

// ---- What teams see --------------------------------------------------------------------------------------

function publicTheme(id, theme) {
  const content = contentOf(theme.published);
  const occupied = theme.occupied || 0;
  return {
    id, name: content.name, description: content.description, order: content.order, revision: theme.publishedRevision,
    capacity: theme.capacity, remaining: Math.max(0, theme.capacity - occupied), full: occupied >= theme.capacity,
    selectionOpen: theme.selectionOpen === true, allowChanges: theme.allowChanges === true,
    statements: content.statements.map(({ order, ...statement }) => statement),
  };
}

// Only released, published themes leave the server. Drafts, counts per PS and other teams never do.
export async function teamView(db, user) {
  const allowed = await eligibility(db, user);
  if (allowed.refused) return allowed.refused;
  const [allocation, released] = await Promise.all([allocationRef(db, allowed.teamId).get(), themesRef(db).where('released', '==', true).get()]);
  const themes = released.docs.filter((doc) => doc.data().published).map((doc) => publicTheme(doc.id, doc.data()))
    .sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name));
  let selection = null;
  if (allocation.exists) {
    const { themeId, psId, chosenBy, updatedAt, source } = allocation.data();
    const theme = themes.find((t) => t.id === themeId);
    const statement = theme?.statements.find((s) => s.id === psId);
    // An organiser never leaves a choice in a hidden theme; if it ever happens, nothing about it is shown.
    selection = statement
      ? { themeId, themeName: theme.name, psId, title: statement.title, chosenBy: chosenBy || '', savedAt: millis(updatedAt), byOrganiser: source === 'organiser' }
      : { unavailable: true, savedAt: millis(updatedAt) };
  }
  return [200, { state: 'ok', leader: allowed.leader, teamName: allowed.team.teamName, selection, themes }];
}

// ---- Moving a team's allocation (shared by teams and organisers) -----------------------------------------

function log(tx, db, entry) {
  tx.create(activityRef(db).doc(), { ...entry, at: FieldValue.serverTimestamp() });
}

function adjust(counts, psId, by) {
  const next = { ...(counts || {}) };
  next[psId] = Math.max(0, (next[psId] || 0) + by);
  return counted(next);
}

// Write phase only: every read has already happened. target/previous are theme snapshots.
function move(tx, db, { teamId, teamName, allocation, target, previous, psId, actor, source, reason, action }) {
  const sameTheme = allocation && allocation.themeId === target.id;
  const theme = target.data();
  let counts = theme.counts;
  if (sameTheme) counts = adjust(counts, allocation.psId, -1);
  counts = adjust(counts, psId, +1);
  tx.update(target.ref, { counts, occupied: (theme.occupied || 0) + (sameTheme ? 0 : 1) });
  if (allocation && !sameTheme && previous?.exists) {
    const old = previous.data();
    tx.update(previous.ref, { counts: adjust(old.counts, allocation.psId, -1), occupied: Math.max(0, (old.occupied || 0) - 1) });
  }
  tx.set(allocationRef(db, teamId), {
    themeId: target.id, psId, teamName: teamName || '', source, chosenBy: actor, revision: theme.publishedRevision,
    reason: reason || FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(),
    firstChosenAt: allocation?.firstChosenAt || FieldValue.serverTimestamp(),
  }, { merge: true });
  log(tx, db, {
    action, actor, teamId, teamName: teamName || '', themeId: target.id, psId,
    from: allocation ? `${allocation.themeId}/${allocation.psId}` : '', reason: reason || '',
  });
}

// Read phase for releasing a team's allocation: returns what release() needs.
export async function readAllocation(tx, db, teamId) {
  const snap = await tx.get(allocationRef(db, teamId));
  if (!snap.exists) return null;
  const theme = await tx.get(themeRef(db, snap.data().themeId));
  return { snap, theme };
}

// Write phase: frees the team's slot in its theme and deletes the allocation, in the caller's transaction.
export function release(tx, db, found, { actor, teamId, teamName, action, reason }) {
  if (!found) return;
  const { psId, themeId } = found.snap.data();
  if (found.theme.exists) {
    const theme = found.theme.data();
    tx.update(found.theme.ref, { counts: adjust(theme.counts, psId, -1), occupied: Math.max(0, (theme.occupied || 0) - 1) });
  }
  tx.delete(found.snap.ref);
  log(tx, db, { action, actor, teamId, teamName: teamName || found.snap.data().teamName || '', themeId, psId, from: `${themeId}/${psId}`, reason: reason || '' });
}

const sameChoice = (a, b) => (a?.themeId ?? null) === (b?.themeId ?? null) && (a?.psId ?? null) === (b?.psId ?? null);

// The choice a request says it is replacing: null, or { themeId, psId }. undefined when unusable.
function expectedChoice(value) {
  if (value === null) return null;
  if (value && docId(value.themeId) && typeof value.psId === 'string' && psIdPattern.test(value.psId)) return { themeId: value.themeId, psId: value.psId };
  return undefined;
}

// ---- A team leader chooses ---------------------------------------------------------------------------------

export async function choose(db, user, body) {
  const themeId = body?.themeId;
  const psId = typeof body?.psId === 'string' ? body.psId.toUpperCase() : '';
  // Unknown and hidden themes get the same answer, so IDs cannot be probed.
  if (!docId(themeId) || !psIdPattern.test(psId)) return [404, { error: notAvailable, state: 'unavailable' }];
  const expected = expectedChoice(body?.current);
  if (expected === undefined || !Number.isInteger(body?.revision)) return [400, { error: 'Refresh the page and try again.' }];

  return db.runTransaction(async (tx) => {
    const allowed = await eligibility(db, user, tx);
    if (allowed.refused) return allowed.refused;
    if (!allowed.leader) return [403, { error: 'Only your team leader can choose the problem statement.', state: 'not-leader' }];
    const [allocationSnap, target] = await tx.getAll(allocationRef(db, allowed.teamId), themeRef(db, themeId));
    const allocation = allocationSnap.exists ? allocationSnap.data() : null;
    const previous = allocation && allocation.themeId !== themeId ? await tx.get(themeRef(db, allocation.themeId)) : null;

    const theme = target.exists ? target.data() : null;
    const visible = theme?.released === true && theme.published;
    if (!visible || !contentOf(theme.published).statements.some((s) => s.id === psId)) return [404, { error: notAvailable, state: 'unavailable' }];
    // A repeated or retried request for the choice already saved changes nothing and takes no extra place.
    if (allocation && allocation.themeId === themeId && allocation.psId === psId) return [200, { saved: true, unchanged: true }];
    if (!sameChoice(allocation, expected)) {
      return [409, { error: 'Your team\'s choice changed since this page loaded. Check the saved choice, then try again.', state: 'stale' }];
    }
    if (body.revision !== theme.publishedRevision) {
      return [409, { error: 'The organisers updated this theme since this page loaded. Read the latest version, then choose again.', state: 'stale' }];
    }
    if (!theme.selectionOpen) return [409, { error: 'Selection is closed for this theme.', state: 'closed' }];
    if (allocation) {
      const current = allocation.themeId === themeId ? theme : previous?.exists ? previous.data() : null;
      if (current && (!current.selectionOpen || !current.allowChanges)) {
        return [409, { error: 'Your team\'s choice is locked. Contact the organisers if it must change.', state: 'locked' }];
      }
    }
    // A full theme takes no new team, but a team already in it may switch to another PS of the same theme.
    if ((!allocation || allocation.themeId !== themeId) && (theme.occupied || 0) >= theme.capacity) {
      return [409, { error: 'This theme is full. Choose a problem statement from another theme.', state: 'full' }];
    }
    move(tx, db, {
      teamId: allowed.teamId, teamName: allowed.team.teamName, allocation, target, previous, psId,
      actor: user.email, source: 'team', action: allocation ? 'team-changed' : 'team-chose',
    });
    return [200, { saved: true }];
  });
}

// ---- Organisers --------------------------------------------------------------------------------------------

function adminTheme(id, theme) {
  const draft = contentOf(theme.draft);
  return {
    id, version: theme.version, draft, published: contentOf(theme.published), publishedRevision: theme.publishedRevision || 0,
    changed: !theme.published || !sameContent(theme.draft, theme.published),
    released: theme.released === true, selectionOpen: theme.selectionOpen === true, allowChanges: theme.allowChanges === true,
    capacity: theme.capacity, occupied: theme.occupied || 0, counts: counted(theme.counts),
    createdAt: millis(theme.createdAt), updatedAt: millis(theme.updatedAt), updatedBy: theme.updatedBy || '',
    publishedAt: millis(theme.publishedAt), publishedBy: theme.publishedBy || '',
  };
}

export async function adminOverview(db) {
  const [themes, allocations, hackathon, activity] = await Promise.all([
    themesRef(db).get(), db.collection('psAllocations').get(),
    db.collection('registrations').where('track', '==', 'hackathon').get(),
    activityRef(db).orderBy('at', 'desc').limit(100).get(),
  ]);
  const teams = hackathon.docs.filter((doc) => doc.data().status === 'confirmed').map((doc) => {
    const team = doc.data();
    return { id: doc.id, teamName: team.teamName, reference: team.reference, leaderEmail: team.memberEmails?.[0] || '', teamSize: team.teamSize };
  });
  return [200, {
    themes: themes.docs.map((doc) => adminTheme(doc.id, doc.data())).sort((a, b) => byOrder(a.draft, b.draft)),
    allocations: allocations.docs.map((doc) => {
      const a = doc.data();
      return { teamId: doc.id, teamName: a.teamName || '', themeId: a.themeId, psId: a.psId, source: a.source, chosenBy: a.chosenBy || '', reason: a.reason || '', savedAt: millis(a.updatedAt) };
    }),
    teams,
    activity: activity.docs.map((doc) => {
      const e = doc.data();
      return { id: doc.id, at: millis(e.at), action: e.action, actor: e.actor, teamName: e.teamName || '', themeId: e.themeId || '', themeName: e.themeName || '', psId: e.psId || '', from: e.from || '', reason: e.reason || '', detail: e.detail || '' };
    }),
  }];
}

const fieldsError = (errors) => [400, { error: 'Check the highlighted fields.', fields: errors }];

export async function createTheme(db, user, body) {
  const { errors, value } = validateTheme(body);
  if (Object.keys(errors).length) return fieldsError(errors);
  const ref = themesRef(db).doc();
  await db.runTransaction(async (tx) => {
    tx.create(ref, {
      draft: { name: value.name, description: value.description, order: value.order, statements: [] }, published: null, publishedRevision: 0,
      released: false, selectionOpen: false, allowChanges: true, capacity: value.capacity, occupied: 0, counts: {}, version: 1,
      createdAt: FieldValue.serverTimestamp(), createdBy: user.email, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.email,
    });
    log(tx, db, { action: 'theme-created', actor: user.email, themeId: ref.id, themeName: value.name, detail: `Capacity ${value.capacity}` });
  });
  return [201, { theme: adminTheme(ref.id, (await ref.get()).data()) }];
}

// Every change to one theme: refused when the theme changed since the organiser loaded it.
async function changeTheme(db, user, body, work) {
  const id = body?.id;
  if (!docId(id)) return [400, { error: 'Choose a theme.' }];
  if (!Number.isInteger(body?.version)) return [400, { error: 'Refresh the page and try again.' }];
  const ref = themeRef(db, id);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return [404, { error: 'This theme was deleted. Refresh the page.', state: 'removed' }];
    const theme = snap.data();
    if (theme.version !== body.version) {
      return [409, { error: `${theme.updatedBy || 'Another organiser'} changed this theme meanwhile. Review the latest version and try again.`, state: 'stale' }];
    }
    const outcome = await work(tx, snap, theme);
    if (Array.isArray(outcome)) return outcome;
    if (outcome.remove) {
      tx.delete(ref);
    } else {
      // An older oversized draft may be reduced incrementally, but cannot grow or be published.
      if (outcome.update.draft && contentBytes(outcome.update.draft) > limits.themeContentBytes
        && contentBytes(outcome.update.draft) >= contentBytes(theme.draft)) return contentTooLarge();
      if (outcome.update.published && contentBytes(outcome.update.published) > limits.themeContentBytes) return contentTooLarge();
      tx.update(ref, { ...outcome.update, version: theme.version + 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.email });
    }
    log(tx, db, { actor: user.email, themeId: id, themeName: (outcome.update?.draft || theme.draft).name, psId: '', detail: '', ...outcome.log });
    return [200, { done: true }];
  });
  if (result[0] !== 200) return result;
  const after = await ref.get();
  return [200, after.exists ? { theme: adminTheme(id, after.data()) } : { removed: id }];
}

export function updateTheme(db, user, body) {
  const { errors, value } = validateTheme(body);
  if (Object.keys(errors).length) return fieldsError(errors);
  return changeTheme(db, user, body, (tx, snap, theme) => {
    if (value.capacity < (theme.occupied || 0)) {
      const error = `${theme.occupied} teams already chose this theme. Capacity cannot go below that.`;
      return [409, { error, fields: { capacity: error } }];
    }
    const detail = value.capacity !== theme.capacity ? `Capacity ${theme.capacity} → ${value.capacity}` : '';
    return {
      update: { draft: { ...contentOf(theme.draft), name: value.name, description: value.description, order: value.order }, capacity: value.capacity },
      log: { action: 'theme-edited', detail },
    };
  });
}

// IDs are unique across every theme's draft and published content, so a choice always names one PS.
async function idTaken(tx, db, themeId, id, except) {
  const all = await tx.get(themesRef(db));
  return all.docs.some((doc) => {
    const theme = doc.data();
    const ids = [...contentOf(theme.draft).statements, ...(contentOf(theme.published)?.statements || [])].map((s) => s.id);
    if (doc.id !== themeId) return ids.includes(id);
    // In its own theme, the statement being edited may keep its ID.
    return contentOf(theme.draft).statements.some((s) => s.id === id && s.id !== except);
  });
}

export function saveStatement(db, user, body) {
  const { errors, value } = validateStatement(body?.statement);
  if (Object.keys(errors).length) return fieldsError(errors);
  const original = body?.originalId == null ? null : String(body.originalId).toUpperCase();
  return changeTheme(db, user, body, async (tx, snap, theme) => {
    const draft = contentOf(theme.draft);
    if (original && !draft.statements.some((s) => s.id === original)) {
      return [409, { error: 'This problem statement was removed from the draft meanwhile. Refresh the page.', state: 'stale' }];
    }
    if (!original && draft.statements.length >= limits.statements) return [409, { error: `A theme can hold at most ${limits.statements} problem statements.` }];
    if (await idTaken(tx, db, snap.id, value.id, original)) {
      return [409, { error: `${value.id} is already used by another problem statement.`, fields: { id: 'This ID is already in use.' } }];
    }
    // Renaming the ID of a chosen PS would strand the teams that chose it.
    if (original && original !== value.id && (theme.counts?.[original] || 0) > 0) {
      const error = `${theme.counts[original]} team(s) chose ${original}. Move them to another PS before changing its ID.`;
      return [409, { error, fields: { id: error } }];
    }
    const statements = original ? draft.statements.map((s) => (s.id === original ? value : s)) : [...draft.statements, value];
    return {
      update: { draft: { ...draft, statements: statements.map(statementOf).sort(byOrder) } },
      log: { action: original ? 'ps-draft-edited' : 'ps-draft-added', psId: value.id, detail: original && original !== value.id ? `ID ${original} → ${value.id}` : '' },
    };
  });
}

export function deleteStatement(db, user, body) {
  const psId = typeof body?.psId === 'string' ? body.psId.toUpperCase() : '';
  return changeTheme(db, user, body, (tx, snap, theme) => {
    const draft = contentOf(theme.draft);
    if (!draft.statements.some((s) => s.id === psId)) return [404, { error: 'This problem statement is no longer in the draft. Refresh the page.', state: 'stale' }];
    if ((theme.counts?.[psId] || 0) > 0) {
      return [409, { error: `${theme.counts[psId]} team(s) chose ${psId}. Move them to another PS before removing it.` }];
    }
    return { update: { draft: { ...draft, statements: draft.statements.filter((s) => s.id !== psId) } }, log: { action: 'ps-draft-removed', psId } };
  });
}

export function publish(db, user, body) {
  return changeTheme(db, user, body, (tx, snap, theme) => {
    const draft = contentOf(theme.draft);
    if (!draft.statements.length) return [409, { error: 'Add at least one problem statement before publishing.' }];
    if (theme.published && sameContent(theme.draft, theme.published)) return [409, { error: 'There are no unpublished changes.' }];
    // Every PS a team has chosen must stay in the published version, so allocations survive every revision.
    const missing = Object.keys(counted(theme.counts)).filter((id) => !draft.statements.some((s) => s.id === id));
    if (missing.length) return [409, { error: `Teams chose ${missing.join(', ')}, which the draft no longer contains. Move those teams first.` }];
    const revision = (theme.publishedRevision || 0) + 1;
    return {
      update: { published: draft, publishedRevision: revision, publishedAt: FieldValue.serverTimestamp(), publishedBy: user.email },
      log: { action: 'theme-published', detail: `Revision ${revision}${theme.released ? ' (visible to teams)' : ''}` },
    };
  });
}

export function setRelease(db, user, body) {
  if (typeof body?.released !== 'boolean') return [400, { error: 'Choose release or withdraw.' }];
  return changeTheme(db, user, body, (tx, snap, theme) => {
    if (body.released) {
      if (!theme.published) return [409, { error: 'Publish the draft before releasing this theme.' }];
      return { update: { released: true }, log: { action: 'theme-released', detail: `Revision ${theme.publishedRevision}` } };
    }
    if (theme.selectionOpen) return [409, { error: 'Close selection before withdrawing this theme.' }];
    if ((theme.occupied || 0) > 0) return [409, { error: `${theme.occupied} team(s) chose this theme. Move them before withdrawing it.` }];
    return { update: { released: false }, log: { action: 'theme-withdrawn' } };
  });
}

export function setSelection(db, user, body) {
  if (typeof body?.selectionOpen !== 'boolean' || typeof body?.allowChanges !== 'boolean') return [400, { error: 'Choose the selection settings.' }];
  return changeTheme(db, user, body, (tx, snap, theme) => {
    if (body.selectionOpen && !theme.released) return [409, { error: 'Release the theme to teams before opening selection.' }];
    const detail = `Selection ${body.selectionOpen ? 'open' : 'closed'} · changes ${body.allowChanges ? 'allowed' : 'locked'}`;
    return { update: { selectionOpen: body.selectionOpen, allowChanges: body.allowChanges }, log: { action: 'selection-changed', detail } };
  });
}

export function deleteTheme(db, user, body) {
  return changeTheme(db, user, body, (tx, snap, theme) => {
    if (theme.released) return [409, { error: 'Withdraw this theme from teams before deleting it.' }];
    if ((theme.occupied || 0) > 0) return [409, { error: `${theme.occupied} team(s) chose this theme. Move them before deleting it.` }];
    return { remove: true, log: { action: 'theme-deleted' } };
  });
}

// An organiser moves a team to another PS (or clears its choice), always with a reason. Theme capacity still applies;
// the selection window does not, because organisers resolve problems after it closes.
export async function assign(db, user, body) {
  const teamId = body?.teamId;
  if (!docId(teamId)) return [400, { error: 'Choose a team.' }];
  const reason = cleanReason(body?.reason);
  if (!reason) {
    const error = `Write a reason of ${limits.reason[0]}–${limits.reason[1]} characters for the activity log.`;
    return [400, { error, fields: { reason: error } }];
  }
  const clearing = body?.themeId === null;
  const psId = typeof body?.psId === 'string' ? body.psId.toUpperCase() : '';
  if (!clearing && (!docId(body?.themeId) || !psIdPattern.test(psId))) return [400, { error: 'Choose a problem statement.' }];
  const expected = expectedChoice(body?.current);
  if (expected === undefined) return [400, { error: 'Refresh the page and try again.' }];

  return db.runTransaction(async (tx) => {
    const [teamSnap, allocationSnap] = await tx.getAll(registrationRef(db, teamId), allocationRef(db, teamId));
    const team = teamSnap.exists ? teamSnap.data() : null;
    if (!team || team.track !== 'hackathon' || team.status !== 'confirmed') {
      return [409, { error: 'Only confirmed Hackathon teams can hold a problem statement. Refresh the page.', state: 'stale' }];
    }
    const allocation = allocationSnap.exists ? allocationSnap.data() : null;
    if (!sameChoice(allocation, expected)) {
      return [409, { error: `${team.teamName}'s choice changed meanwhile. Review it and try again.`, state: 'stale' }];
    }
    if (clearing) {
      if (!allocation) return [409, { error: `${team.teamName} has no problem statement to clear.` }];
      const found = { snap: allocationSnap, theme: await tx.get(themeRef(db, allocation.themeId)) };
      release(tx, db, found, { actor: user.email, teamId, teamName: team.teamName, action: 'organiser-cleared', reason });
      return [200, { done: true }];
    }
    const target = await tx.get(themeRef(db, body.themeId));
    const previous = allocation && allocation.themeId !== body.themeId ? await tx.get(themeRef(db, allocation.themeId)) : null;
    const theme = target.exists ? target.data() : null;
    if (!theme?.released || !theme.published || !contentOf(theme.published).statements.some((s) => s.id === psId)) {
      return [409, { error: 'Teams can only be moved to a published PS in a released theme.' }];
    }
    if (allocation && allocation.themeId === body.themeId && allocation.psId === psId) return [409, { error: `${team.teamName} already has ${psId}.` }];
    if ((!allocation || allocation.themeId !== body.themeId) && (theme.occupied || 0) >= theme.capacity) {
      return [409, { error: 'That theme is full. Raise its capacity or free a place first.' }];
    }
    move(tx, db, {
      teamId, teamName: team.teamName, allocation, target, previous, psId, actor: user.email, source: 'organiser', reason,
      action: allocation ? 'organiser-moved' : 'organiser-assigned',
    });
    return [200, { done: true }];
  });
}
