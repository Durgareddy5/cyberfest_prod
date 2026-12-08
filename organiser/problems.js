// Organiser desk: Hackathon themes and problem statements (data model in api/_problems.js).
//   #ps              Themes, placed teams, teams without a choice, activity log, CSV export.
//   #ps/new          Create a theme.
//   #ps/theme=<id>   One theme: draft editing and preview, publish, release, selection controls, teams per PS.
// Every change goes through /api/admin, which checks ADMIN_EMAILS and the theme's version on the server.
import { downloadCsv, isoTime } from '/organiser/csv.js';
import { themeSection } from '/dashboard/problems-view.js';

let ui = null;          // helpers shared with organiser.js
let data = null;        // the latest psOverview
let preview = false;    // the draft preview is open on the theme page
let editing = null;     // { themeId, originalId } while a PS editor is open

const actionText = {
  'theme-created': 'Created theme', 'theme-edited': 'Edited theme details', 'ps-draft-added': 'Added draft PS', 'ps-draft-edited': 'Edited draft PS',
  'ps-draft-removed': 'Removed draft PS', 'theme-published': 'Published', 'theme-released': 'Released to teams', 'theme-withdrawn': 'Withdrew from teams',
  'selection-changed': 'Changed selection', 'theme-deleted': 'Deleted theme', 'team-chose': 'Team chose', 'team-changed': 'Team changed its choice',
  'organiser-assigned': 'Assigned a team', 'organiser-moved': 'Moved a team', 'organiser-cleared': 'Cleared a team\'s choice', 'team-removed': 'Team removed; place released',
};

export function initProblems(helpers) { ui = helpers; }

// ---- Data -------------------------------------------------------------------------------------------------

async function load() { data = await ui.api('/api/admin?operation=psOverview'); }
const themeById = (id) => data.themes.find((t) => t.id === id);
const allocationOf = (teamId) => data.allocations.find((a) => a.teamId === teamId) || null;
const teamById = (id) => data.teams.find((t) => t.id === id);
const publishedTitle = (theme, psId) => theme?.published?.statements.find((s) => s.id === psId)?.title || '';
const themeName = (id) => { const t = themeById(id); return t ? (t.published?.name || t.draft.name) : 'Deleted theme'; };

// Organiser changes: when the theme or team changed meanwhile, reload so the latest state is on screen, then show why.
async function act(operation, body, fieldPrefix = '') {
  try { return await ui.post(`/api/admin?operation=${operation}`, body); }
  catch (error) {
    if (error.fields) showFieldErrors(error.fields, fieldPrefix);
    if ((error.status === 409 && !error.fields) || error.status === 404) {
      await load().catch(() => {});
      route(false);
    }
    throw error;
  }
}

function replaceTheme(theme) {
  const index = data.themes.findIndex((t) => t.id === theme.id);
  if (index >= 0) data.themes[index] = theme; else data.themes.push(theme);
}

// ---- Small building blocks ----------------------------------------------------------------------------

const e = (tag, attributes, ...children) => ui.element(tag, attributes, ...children.flat());
const b = (...args) => ui.button(...args);
const tag = (cls, label) => e('span', { class: `chip ${cls}` }, label);

function stateChips(theme) {
  const chips = [];
  if (!theme.published) chips.push(tag('ps-draft', 'Draft only'));
  else chips.push(tag(theme.released ? 'ps-live' : 'ps-hidden', theme.released ? 'Released' : 'Not released'));
  if (theme.released) chips.push(tag(theme.selectionOpen ? 'ps-live' : 'ps-hidden', theme.selectionOpen ? 'Selection open' : 'Selection closed'));
  if (theme.released && theme.selectionOpen && !theme.allowChanges) chips.push(tag('ps-hidden', 'Changes locked'));
  if (theme.changed && theme.published) chips.push(tag('ps-draft', 'Unpublished changes'));
  return e('span', { class: 'ps-chips' }, ...chips);
}

function meter(occupied, capacity) {
  const share = capacity ? Math.min(1, occupied / capacity) : 1;
  return e('span', { class: `ps-meter${occupied >= capacity ? ' is-full' : ''}`, 'aria-hidden': 'true' }, e('i', { style: `--share:${share}` }));
}

function field(id, label, control, hint) {
  control.id = id;
  control.setAttribute('aria-describedby', `${id}-error${hint ? ` ${id}-hint` : ''}`);
  control.addEventListener('input', () => { control.removeAttribute('aria-invalid'); document.getElementById(`${id}-error`).hidden = true; });
  return e('div', { class: 'field' }, e('label', { for: id }, label), control,
    hint ? e('span', { class: 'hint', id: `${id}-hint` }, hint) : null,
    e('span', { class: 'field-error', id: `${id}-error`, hidden: true }));
}

function input(value, extra = {}) {
  const node = e('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', ...extra });
  node.value = value ?? '';
  return node;
}

function textarea(value, rows = 4, extra = {}) {
  const node = e('textarea', { rows: String(rows), ...extra });
  node.value = value ?? '';
  return node;
}

function showFieldErrors(fields, prefix) {
  let first = null;
  for (const [name, text] of Object.entries(fields)) {
    const control = document.getElementById(prefix + name);
    const error = document.getElementById(`${prefix}${name}-error`);
    if (!control || !error) continue;
    control.setAttribute('aria-invalid', 'true');
    error.textContent = text;
    error.hidden = false;
    first ||= control;
  }
  first?.focus();
}

// ---- Overview -----------------------------------------------------------------------------------------

function stats() {
  const released = data.themes.filter((t) => t.released);
  const placed = data.allocations.length;
  const left = released.reduce((sum, t) => sum + Math.max(0, t.capacity - t.occupied), 0);
  const cell = (label, value, detail) => e('div', { class: 'stat' }, e('p', { class: 'stat-label' }, label), e('p', { class: 'stat-value' }, value), e('p', { class: 'stat-split' }, detail));
  return e('div', { class: 'stats' },
    cell('Teams placed', String(placed), `of ${data.teams.length} confirmed Hackathon team${data.teams.length === 1 ? '' : 's'}`),
    cell('Places left', String(left), `in ${released.length} released theme${released.length === 1 ? '' : 's'}`),
    cell('Themes', String(data.themes.length), `${released.length} released · ${data.themes.filter((t) => t.selectionOpen).length} open for selection`),
    cell('Unpublished', String(data.themes.filter((t) => t.changed).length), 'themes with draft changes'));
}

function themeRows() {
  if (!data.themes.length) return e('p', { class: 'empty' }, 'No themes yet. Create the first theme, add its problem statements, then publish and release it.');
  return e('ul', { class: 'rows ps-rows', 'aria-label': 'Themes' }, ...data.themes.map((theme) => e('li', {},
    e('a', { class: 'row ps-row', href: `#ps/theme=${encodeURIComponent(theme.id)}` },
      e('span', { class: 'cell team' }, e('b', {}, theme.draft.name), e('span', { class: 'quiet' }, `${theme.draft.statements.length} problem statement${theme.draft.statements.length === 1 ? '' : 's'} in draft${theme.published ? ` · revision ${theme.publishedRevision} published` : ''}`)),
      e('span', { class: 'cell' }, e('span', { class: 'cell-label' }, 'Teams'), e('span', { class: 'ps-occupancy' }, meter(theme.occupied, theme.capacity), `${theme.occupied} / ${theme.capacity}`)),
      e('span', { class: 'cell state' }, stateChips(theme))))));
}

function teamLabel(team) { return [e('b', {}, team.teamName), e('span', { class: 'mono quiet' }, team.reference || '')]; }

function allocationTable() {
  const rows = data.teams.map((team) => ({ team, allocation: allocationOf(team.id) }))
    .sort((x, y) => (!!x.allocation - !!y.allocation) || x.team.teamName.localeCompare(y.team.teamName));
  if (!rows.length) return e('p', { class: 'empty' }, 'No confirmed Hackathon teams yet.');
  const table = e('table', { class: 'members ps-table' },
    e('thead', {}, e('tr', {}, ...['Team', 'Theme', 'Problem statement', 'Set by', 'Saved', ''].map((h) => e('th', { scope: 'col' }, h)))),
    e('tbody', {}, ...rows.map(({ team, allocation }) => e('tr', {},
      e('th', { scope: 'row' }, e('span', { class: 'ps-team' }, ...teamLabel(team))),
      e('td', {}, allocation ? themeName(allocation.themeId) : e('span', { class: 'quiet' }, 'Not chosen')),
      e('td', {}, allocation ? [e('span', { class: 'ps-id' }, allocation.psId), ' ', publishedTitle(themeById(allocation.themeId), allocation.psId)] : '—'),
      e('td', {}, allocation ? (allocation.source === 'organiser' ? `Organiser (${allocation.chosenBy})` : allocation.chosenBy) : '—'),
      e('td', {}, allocation ? ui.when(allocation.savedAt) : '—'),
      e('td', {}, b(allocation ? 'Move…' : 'Assign…', () => moveTeam(team.id), 'action secondary small'))))));
  return e('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Hackathon teams and their problem statements' }, table);
}

function activityTable() {
  if (!data.activity.length) return e('p', { class: 'empty' }, 'No changes yet.');
  const subject = (entry) => [entry.teamName, entry.themeId ? (entry.themeName || themeName(entry.themeId)) : '', entry.psId].filter(Boolean).join(' · ');
  const notes = (entry) => [entry.from && entry.action !== 'team-chose' ? `from ${entry.from.split('/').pop()}` : '', entry.detail, entry.reason ? `Reason: ${entry.reason}` : ''].filter(Boolean).join(' · ');
  const table = e('table', { class: 'members ps-table' },
    e('thead', {}, e('tr', {}, ...['When', 'Who', 'What', 'Theme / PS / team', 'Notes'].map((h) => e('th', { scope: 'col' }, h)))),
    e('tbody', {}, ...data.activity.map((entry) => e('tr', {},
      e('td', { class: 'nowrap' }, ui.when(entry.at)), e('td', {}, entry.actor || '—'), e('td', {}, actionText[entry.action] || entry.action),
      e('td', {}, subject(entry) || '—'), e('td', {}, notes(entry) || '')))));
  return e('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': 'Activity log' }, table);
}

function renderOverview(focus) {
  // The page title already says "Problem statements", so the overview starts with its explanation.
  ui.board.replaceChildren(e('div', { class: 'view' },
    e('p', { class: 'lead' }, 'Each theme has one team capacity, shared by all of its problem statements. Edits stay in the draft until you publish; teams see a theme only after you release it, and choose only while its selection is open.'),
    stats(),
    e('div', { class: 'toolbar ps-toolbar' },
      e('div', { class: 'control-actions' }, e('a', { class: 'action', href: '#ps/new' }, 'New theme')),
      e('div', { class: 'exports' },
        e('span', { class: 'hint' }, 'Export'),
        b('Allocations CSV', exportAllocations, 'action secondary small'),
        b('Refresh', refresh, 'action link small'))),
    e('p', { class: 'section-label' }, `Themes · ${data.themes.length}`),
    themeRows(),
    e('p', { class: 'section-label' }, `Hackathon teams · ${data.allocations.length} of ${data.teams.length} placed`),
    allocationTable(),
    e('p', { class: 'section-label' }, 'Activity · latest 100'),
    activityTable()));
  if (focus) ui.board.focus();
}

// ---- New theme and theme details ----------------------------------------------------------------------

function themeForm(theme) {
  const prefix = theme ? 'theme-' : 'new-';
  const values = theme ? { ...theme.draft, capacity: theme.capacity } : { name: '', description: '', order: data.themes.length + 1, capacity: 10 };
  const form = e('form', { class: 'ps-form', novalidate: true },
    field(`${prefix}name`, 'Theme name', input(values.name, { maxlength: '80', required: true })),
    field(`${prefix}description`, 'Description (optional)', textarea(values.description, 3, { maxlength: '2000' }), 'Plain text. Teams see it above the problem statements.'),
    e('div', { class: 'ps-form-row' },
      field(`${prefix}capacity`, 'Team capacity', input(String(values.capacity), { inputmode: 'numeric', maxlength: '4', required: true }),
        theme ? `Teams across all of this theme's problem statements. ${theme.occupied} already chose it, so it cannot go below ${theme.occupied}.` : 'Teams across all of this theme\'s problem statements.'),
      field(`${prefix}order`, 'Display order', input(String(values.order), { inputmode: 'numeric', maxlength: '3' }), 'Lower numbers are shown first.')),
    e('div', { class: 'decide-actions' }, e('button', { type: 'submit', class: 'action' }, theme ? 'Save theme details' : 'Create theme'),
      theme ? null : e('a', { class: 'action link', href: '#ps' }, 'Cancel')));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const read = (name) => document.getElementById(prefix + name).value;
    const body = { name: read('name'), description: read('description'), order: Number(read('order') || 0), capacity: Number(read('capacity')) };
    ui.run(async () => {
      if (!theme) {
        const result = await act('psThemeCreate', body, prefix);
        await load();
        location.hash = `ps/theme=${encodeURIComponent(result.theme.id)}`;
        ui.success(`${result.theme.draft.name} was created as a draft. Add its problem statements, then publish and release it.`);
      } else {
        const result = await act('psThemeUpdate', { id: theme.id, version: theme.version, ...body }, prefix);
        replaceTheme(result.theme);
        renderTheme(theme.id);
        ui.success('Theme details saved. Name, description and order reach teams when you publish; capacity applies now.');
      }
    });
  });
  return form;
}

function renderNew(focus) {
  const heading = e('h2', { tabindex: '-1' }, 'New theme');
  ui.board.replaceChildren(e('div', { class: 'view' },
    e('div', { class: 'team-nav' }, e('a', { class: 'action link', href: '#ps' }, '← All themes')),
    heading, e('p', { class: 'lead' }, 'A new theme starts as a private draft. Teams see nothing until you publish and release it.'),
    themeForm(null)));
  if (focus) heading.focus();
}

// ---- One theme ----------------------------------------------------------------------------------------

function psStatus(theme, statement) {
  const live = theme.published?.statements.find((s) => s.id === statement.id);
  if (!live) return ['ps-draft', theme.published ? 'New in draft' : 'Draft'];
  return JSON.stringify(live) === JSON.stringify(statement) ? ['ps-live', 'Published'] : ['ps-draft', 'Edited in draft'];
}

function statementEditor(theme, statement) {
  const p = 'ps-';
  const values = statement || { id: '', title: '', description: '', requirements: '', deliverables: '', order: theme.draft.statements.length + 1 };
  const form = e('form', { class: 'ps-form ps-editor', novalidate: true, 'aria-label': statement ? `Edit ${statement.id}` : 'New problem statement' },
    e('div', { class: 'ps-form-row' },
      field(`${p}id`, 'ID', input(values.id, { maxlength: '24', required: true, class: 'mono' }), 'Letters, digits and dashes, unique across all themes. For example AIS-01.'),
      field(`${p}order`, 'Display order', input(String(values.order), { inputmode: 'numeric', maxlength: '3' }))),
    field(`${p}title`, 'Title', input(values.title, { maxlength: '140', required: true })),
    field(`${p}description`, 'Description', textarea(values.description, 6, { maxlength: '6000', required: true }), 'Plain text; line breaks are kept.'),
    field(`${p}requirements`, 'Requirements (optional)', textarea(values.requirements, 4, { maxlength: '4000' })),
    field(`${p}deliverables`, 'Deliverables (optional)', textarea(values.deliverables, 4, { maxlength: '4000' })),
    e('div', { class: 'decide-actions' },
      e('button', { type: 'submit', class: 'action' }, statement ? 'Save to draft' : 'Add to draft'),
      b('Cancel', () => { editing = null; renderTheme(theme.id); }, 'action link')));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const read = (name) => document.getElementById(p + name).value;
    const next = { id: read('id'), title: read('title'), description: read('description'), requirements: read('requirements'), deliverables: read('deliverables'), order: Number(read('order') || 0) };
    ui.run(async () => {
      const result = await act('psStatementSave', { id: theme.id, version: theme.version, originalId: statement?.id ?? null, statement: next }, p);
      replaceTheme(result.theme);
      editing = null;
      renderTheme(theme.id);
      ui.success(`${next.id.toUpperCase()} saved to the draft. Teams see it after you publish.`);
    });
  });
  return form;
}

function statementRows(theme) {
  const list = e('ul', { class: 'rows', 'aria-label': 'Problem statements in the draft' });
  for (const statement of theme.draft.statements) {
    if (editing?.themeId === theme.id && editing.originalId === statement.id) { list.append(e('li', {}, statementEditor(theme, statement))); continue; }
    const [cls, label] = psStatus(theme, statement);
    const teams = theme.counts[statement.id] || 0;
    list.append(e('li', { class: 'ps-statement' },
      e('span', { class: 'cell team' }, e('span', {}, e('span', { class: 'ps-id' }, statement.id), ' ', e('b', {}, statement.title)), e('span', { class: 'quiet' }, `Order ${statement.order}`)),
      e('span', { class: 'cell' }, e('span', { class: 'cell-label' }, 'Teams'), String(teams)),
      e('span', { class: 'cell' }, tag(cls, label)),
      e('span', { class: 'cell ps-row-actions' },
        b('Edit', () => { editing = { themeId: theme.id, originalId: statement.id }; renderTheme(theme.id); document.getElementById('ps-title')?.focus(); }, 'action secondary small'),
        b('Remove', () => removeStatement(theme, statement), 'action danger small', { disabled: teams > 0, title: teams ? 'Move its teams first' : false }))));
  }
  // Published PS that the draft dropped are shown so organisers notice before publishing.
  for (const live of theme.published?.statements || []) {
    if (theme.draft.statements.some((s) => s.id === live.id)) continue;
    list.append(e('li', { class: 'ps-statement' },
      e('span', { class: 'cell team' }, e('span', {}, e('span', { class: 'ps-id' }, live.id), ' ', e('b', {}, live.title))),
      e('span', { class: 'cell' }, ''), e('span', { class: 'cell' }, tag('ps-draft', 'Removed in draft')), e('span', { class: 'cell' }, '')));
  }
  if (editing?.themeId === theme.id && editing.originalId === null) list.append(e('li', {}, statementEditor(theme, null)));
  return list;
}

function controls(theme) {
  const box = e('div', { class: 'control ps-control' });
  const copy = !theme.published ? 'Not published yet. Teams see nothing.'
    : !theme.released ? `Revision ${theme.publishedRevision} is published but not released. Teams see nothing.`
      : theme.selectionOpen ? `Teams read revision ${theme.publishedRevision} and team leaders can choose now.`
        : `Teams read revision ${theme.publishedRevision}. Selection is closed; saved choices stay visible.`;
  const actions = e('div', { class: 'control-actions' },
    b(theme.published ? 'Publish changes' : 'Publish draft', () => publish(theme), 'action', { disabled: !theme.changed || !theme.draft.statements.length }),
    theme.released ? b('Withdraw from teams', () => setRelease(theme, false), 'action secondary') : b('Release to teams', () => setRelease(theme, true), 'action secondary', { disabled: !theme.published }),
    theme.selectionOpen ? b('Close selection', () => setSelection(theme, false, theme.allowChanges), 'action secondary')
      : b('Open selection', () => setSelection(theme, true, theme.allowChanges), 'action secondary', { disabled: !theme.released }));
  const allow = e('input', { type: 'checkbox', id: 'ps-allow' });
  allow.checked = theme.allowChanges;
  allow.addEventListener('change', () => setSelection(theme, theme.selectionOpen, allow.checked));
  box.append(e('div', { class: 'control-copy' }, stateChips(theme), e('p', {}, copy),
    theme.changed && theme.published ? e('p', { class: 'hint' }, 'The draft has changes teams cannot see yet.') : null,
    e('label', { class: 'ps-check', for: 'ps-allow' }, allow, 'Let team leaders change their choice while selection is open')), actions);
  return box;
}

function teamsByStatement(theme) {
  const holders = data.allocations.filter((a) => a.themeId === theme.id);
  if (!holders.length) return e('p', { class: 'empty' }, 'No team has chosen this theme yet.');
  const ids = [...new Set([...(theme.published?.statements || []).map((s) => s.id), ...holders.map((h) => h.psId)])];
  return e('div', { class: 'ps-holders' }, ...ids.filter((id) => holders.some((h) => h.psId === id)).map((id) => e('div', {},
    e('p', { class: 'ps-holders-title' }, e('span', { class: 'ps-id' }, id), ` ${publishedTitle(theme, id)} · ${holders.filter((h) => h.psId === id).length} team(s)`),
    e('ul', { class: 'ps-holder-list' }, ...holders.filter((h) => h.psId === id).map((h) => {
      const team = teamById(h.teamId);
      return e('li', {}, e('span', {}, team ? team.teamName : h.teamName, h.source === 'organiser' ? e('span', { class: 'quiet' }, ' · set by organiser') : null),
        b('Move…', () => moveTeam(h.teamId), 'action secondary small'));
    })))));
}

// The draft as teams would see it, with this theme's live places.
function previewPanel(theme) {
  const draftTheme = {
    id: `preview-${theme.id}`, name: theme.draft.name, description: theme.draft.description, capacity: theme.capacity,
    remaining: Math.max(0, theme.capacity - theme.occupied), selectionOpen: theme.selectionOpen, allowChanges: theme.allowChanges,
    statements: theme.draft.statements,
  };
  return e('div', { class: 'ps-preview', role: 'region', 'aria-label': 'Draft preview' },
    e('p', { class: 'hint' }, theme.changed ? 'Preview of the draft. Teams cannot see these changes until you publish.' : 'Preview. This matches what teams see when the theme is released.'),
    themeSection(draftTheme, { headingLevel: 3, open: new Set(theme.draft.statements.slice(0, 1).map((s) => s.id)) }));
}

function renderTheme(id, focus = false) {
  const theme = themeById(id);
  if (!theme) { location.hash = 'ps'; return; }
  const heading = e('h2', { tabindex: '-1' }, theme.draft.name);
  const published = theme.published ? `Revision ${theme.publishedRevision} · ${ui.when(theme.publishedAt)}${theme.publishedBy ? ` · ${theme.publishedBy}` : ''}` : 'Never';
  ui.board.replaceChildren(e('div', { class: 'view team-view' },
    e('div', { class: 'team-nav' }, e('a', { class: 'action link', href: '#ps' }, '← All themes'),
      e('span', { class: 'team-nav-end' }, b(preview ? 'Close preview' : 'Preview draft', () => { preview = !preview; renderTheme(id); document.querySelector('.ps-preview, .team-nav .action.secondary')?.focus?.(); }, 'action secondary small', { 'aria-expanded': String(preview) }))),
    heading,
    ui.facts([
      ['Teams', `${theme.occupied} of ${theme.capacity} places taken · ${Math.max(0, theme.capacity - theme.occupied)} left`],
      ['Published', published],
      ['Last change', `${ui.when(theme.updatedAt)}${theme.updatedBy ? ` · ${theme.updatedBy}` : ''}`],
    ]),
    controls(theme),
    preview ? previewPanel(theme) : null,
    e('p', { class: 'section-label' }, `Problem statements in the draft · ${theme.draft.statements.length}`),
    statementRows(theme),
    editing ? null : e('div', { class: 'decide-actions' }, b('Add problem statement', () => { editing = { themeId: id, originalId: null }; renderTheme(id); document.getElementById('ps-id')?.focus(); }, 'action secondary')),
    e('p', { class: 'section-label' }, 'Teams in this theme'),
    teamsByStatement(theme),
    e('p', { class: 'section-label' }, 'Theme details'),
    themeForm(theme),
    e('div', { class: 'danger-zone' },
      e('p', { class: 'hint' }, theme.released || theme.occupied ? 'To delete this theme, move its teams and withdraw it from teams first.' : 'Deleting removes the theme and its draft and published problem statements.'),
      b('Delete theme', () => deleteTheme(theme), 'action danger', { disabled: theme.released || theme.occupied > 0 }))));
  if (focus) heading.focus();
}

// ---- Theme actions ------------------------------------------------------------------------------------

async function themeAction(theme, operation, body, done) {
  ui.run(async () => {
    const result = await act(operation, { id: theme.id, version: theme.version, ...body });
    if (result.theme) replaceTheme(result.theme);
    renderTheme(theme.id);
    ui.success(done(result.theme || theme));
  });
}

async function publish(theme) {
  const yes = await ui.ask({
    title: `Publish ${theme.draft.name}?`,
    text: theme.released
      ? 'Teams will see the new version straight away. Saved choices are kept; a leader who loaded the old version is asked to review before choosing.'
      : 'The draft becomes the version teams will read once you release the theme. Nothing is shown to teams yet.',
    ok: theme.published ? 'Publish changes' : 'Publish draft',
  });
  if (yes) themeAction(theme, 'psPublish', {}, (t) => `Revision ${t.publishedRevision} is published.${t.released ? ' Teams now see it.' : ' Release the theme when teams should see it.'}`);
}

async function setRelease(theme, released) {
  const yes = await ui.ask(released
    ? { title: `Release ${theme.draft.name} to teams?`, text: `Confirmed Hackathon teams will see revision ${theme.publishedRevision} and the places left. Selection stays closed until you open it.`, ok: 'Release to teams' }
    : { title: `Withdraw ${theme.draft.name}?`, text: 'Teams will no longer see this theme.', ok: 'Withdraw', danger: true });
  if (yes) themeAction(theme, 'psRelease', { released }, () => (released ? 'The theme is released. Teams can read it.' : 'The theme is withdrawn. Teams no longer see it.'));
}

async function setSelection(theme, selectionOpen, allowChanges) {
  if (selectionOpen !== theme.selectionOpen) {
    const yes = await ui.ask(selectionOpen
      ? { title: 'Open selection?', text: `Team leaders can choose a problem statement in ${theme.draft.name} until you close it. ${allowChanges ? 'They can change their choice while it is open.' : 'Their first choice is final.'}`, ok: 'Open selection' }
      : { title: 'Close selection?', text: 'Leaders can no longer choose or change. Saved choices and the theme stay visible to teams.', ok: 'Close selection' });
    if (!yes) return;
  }
  themeAction(theme, 'psSelection', { selectionOpen, allowChanges },
    (t) => `Selection is ${t.selectionOpen ? 'open' : 'closed'}; leaders ${t.allowChanges ? 'may' : 'may not'} change their choice while it is open.`);
}

async function removeStatement(theme, statement) {
  const yes = await ui.ask({ title: `Remove ${statement.id} from the draft?`, text: theme.published?.statements.some((s) => s.id === statement.id) ? 'Teams keep seeing it until you publish the draft.' : 'It was never published.', ok: 'Remove', danger: true });
  if (yes) themeAction(theme, 'psStatementDelete', { psId: statement.id }, () => `${statement.id} was removed from the draft.`);
}

async function deleteTheme(theme) {
  const yes = await ui.ask({ title: `Delete ${theme.draft.name}?`, text: 'The theme and all of its problem statements are deleted. This cannot be undone.', ok: 'Delete theme', danger: true, typed: theme.draft.name });
  if (!yes) return;
  ui.run(async () => {
    await act('psThemeDelete', { id: theme.id, version: theme.version });
    await load();
    location.hash = 'ps';
    ui.success(`${theme.draft.name} was deleted.`);
  });
}

// ---- Moving a team ------------------------------------------------------------------------------------

// An open Move/Assign popup survives a reload of this tab: sessionStorage keeps the team, target and reason for the
// signed-in organiser only. It is never submitted on restore, and it is cleared whenever the popup closes.
const moveKeyPrefix = 'cyberfest.organiser.move:';
const moveKey = () => { const uid = ui.currentUser?.()?.uid; return uid ? moveKeyPrefix + uid : ''; };

function readMoveDraft() {
  try {
    const key = moveKey();
    const saved = key ? JSON.parse(sessionStorage.getItem(key) || 'null') : null;
    return saved && typeof saved.teamId === 'string' ? saved : null;
  } catch { return null; }
}

function writeMoveDraft(saved) {
  try { const key = moveKey(); if (key) sessionStorage.setItem(key, JSON.stringify(saved)); } catch { /* storage unavailable: nothing to restore */ }
}

export function clearMoveDraft() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(moveKeyPrefix)) sessionStorage.removeItem(key);
  } catch { /* storage unavailable */ }
}

const sameAllocation = (a, b) => (a?.themeId || null) === (b?.themeId || null) && (a?.psId || null) === (b?.psId || null);

// After the first load of this tab: reopen a popup that was open when the page was reloaded, if it still makes sense.
function restoreMove() {
  const saved = readMoveDraft();
  if (!saved) return;
  clearMoveDraft();
  const team = teamById(saved.teamId);
  if (!team) { ui.message('The team in your unfinished Move/Assign is no longer a confirmed Hackathon team. Nothing was changed.'); return; }
  moveTeam(team.id, saved);
}

function moveTeam(teamId, saved = null) {
  const team = teamById(teamId);
  if (!team) return;
  const current = allocationOf(teamId);
  const snapshot = current ? { themeId: current.themeId, psId: current.psId } : null;
  const dialog = e('dialog', { 'aria-labelledby': 'move-title' });
  const select = e('select', { id: 'move-target', required: true }, e('option', { value: '' }, 'Choose…'));
  for (const theme of data.themes.filter((t) => t.released && t.published)) {
    const full = theme.occupied >= theme.capacity && current?.themeId !== theme.id;
    const group = e('optgroup', { label: `${theme.published.name} · ${Math.max(0, theme.capacity - theme.occupied)} of ${theme.capacity} left${full ? ' (full)' : ''}` });
    for (const s of theme.published.statements) {
      const here = current?.themeId === theme.id && current.psId === s.id;
      group.append(e('option', { value: `${theme.id}/${s.id}`, disabled: full || here }, `${s.id} · ${s.title}${here ? ' (current)' : ''}`));
    }
    select.append(group);
  }
  if (current) select.append(e('option', { value: 'clear' }, 'No problem statement (clear the choice)'));
  const reason = e('textarea', { id: 'move-reason', rows: '3', maxlength: '300', required: true });
  const error = e('p', { class: 'field-error', role: 'alert', hidden: true });
  const ok = e('button', { type: 'submit', class: 'action', value: 'ok' }, current ? 'Move team' : 'Assign team');
  dialog.append(e('form', { method: 'dialog', class: 'ask' },
    e('h2', { id: 'move-title' }, `${current ? 'Move' : 'Assign'} ${team.teamName}`),
    e('p', { class: 'ask-text' }, current ? `Now: ${current.psId} · ${publishedTitle(themeById(current.themeId), current.psId)} (${themeName(current.themeId)}).` : 'This team has not chosen yet.'),
    e('div', { class: 'field' }, e('label', { for: 'move-target' }, 'New problem statement'), select,
      e('span', { class: 'hint' }, 'Only released themes are listed. A full theme takes no new team.')),
    e('div', { class: 'field' }, e('label', { for: 'move-reason' }, 'Reason (kept in the activity log)'), reason),
    error,
    // formnovalidate: Cancel closes the popup even while the required fields are empty or invalid.
    e('div', { class: 'ask-actions' }, e('button', { type: 'submit', class: 'action secondary', value: 'cancel', formnovalidate: true }, 'Cancel'), ok)));
  ok.addEventListener('click', (event) => {
    const problem = !select.value ? 'Choose where to move the team.' : reason.value.trim().length < 3 ? 'Write a reason of 3–300 characters.' : '';
    if (problem) { event.preventDefault(); error.textContent = problem; error.hidden = false; (select.value ? reason : select).focus(); }
  });
  if (saved) {
    // Restore only what still applies: a target that is still offered, for a team whose choice has not changed since.
    const option = [...select.options].find((o) => o.value === saved.target);
    const stale = !sameAllocation(saved.current, snapshot);
    if (saved.target && option && !option.disabled && !stale) select.value = saved.target;
    else if (saved.target) { error.textContent = stale ? 'This team\'s choice changed since you started. Check it and choose again.' : 'The problem statement you chose is no longer available. Choose again.'; error.hidden = false; }
    reason.value = typeof saved.reason === 'string' ? saved.reason.slice(0, 300) : '';
  }
  const remember = () => writeMoveDraft({ teamId, target: select.value, reason: reason.value, current: snapshot });
  select.addEventListener('change', remember);
  reason.addEventListener('input', remember);
  dialog.addEventListener('close', () => {
    clearMoveDraft();
    dialog.remove();
    if (dialog.returnValue !== 'ok') return;
    const [themeId, psId] = select.value === 'clear' ? [null, null] : select.value.split('/');
    ui.run(async () => {
      await act('psAssign', { teamId, themeId, psId, reason: reason.value, current: current ? { themeId: current.themeId, psId: current.psId } : null });
      await load();
      route(false);
      ui.success(themeId ? `${team.teamName} now has ${psId}.` : `${team.teamName}'s choice was cleared and its place released.`);
    });
  });
  document.body.append(dialog);
  dialog.showModal();
  remember();
  (saved && select.value ? reason : select).focus();
}

// ---- CSV ----------------------------------------------------------------------------------------------

function exportAllocations() {
  if (!data.teams.length) { ui.message('There are no confirmed Hackathon teams to export.'); return; }
  const rows = [['Team name', 'Reference', 'Leader email', 'Theme', 'PS ID', 'PS title', 'Set by', 'Organiser reason', 'Saved']];
  for (const team of [...data.teams].sort((x, y) => x.teamName.localeCompare(y.teamName))) {
    const a = allocationOf(team.id);
    const theme = a ? themeById(a.themeId) : null;
    rows.push([team.teamName, team.reference, team.leaderEmail, a ? themeName(a.themeId) : '', a?.psId || '', a ? publishedTitle(theme, a.psId) : '',
      a ? (a.source === 'organiser' ? `Organiser ${a.chosenBy}` : a.chosenBy) : '', a?.reason || '', a ? isoTime(a.savedAt) : '']);
  }
  downloadCsv(rows, `cyberfest-hackathon-allocations-${new Date().toISOString().slice(0, 10)}.csv`);
  ui.success(`Downloaded ${data.teams.length} team${data.teams.length === 1 ? '' : 's'} (${data.allocations.length} placed).`);
}

// ---- Routing ------------------------------------------------------------------------------------------

function refresh() {
  ui.run(async () => { await load(); route(false); ui.success('Updated.'); });
}

function draw(focus) {
  const hash = location.hash;
  const match = hash.match(/^#ps\/theme=(.+)$/);
  if (match) {
    const id = decodeURIComponent(match[1]);
    if (editing && editing.themeId !== id) editing = null;
    renderTheme(id, focus);
  } else if (hash === '#ps/new') {
    renderNew(focus);
  } else {
    editing = null;
    renderOverview(focus);
  }
}

export async function route(focus = true) {
  if (data) { draw(focus); return; }
  ui.board.replaceChildren(e('div', { class: 'view' }, e('p', { class: 'lead' }, 'Loading problem statements…')));
  try {
    await load();
    draw(focus);
    restoreMove();
  } catch (error) {
    if (error.status === 401 || error.status === 403) { clearMoveDraft(); throw error; }
    ui.board.replaceChildren(e('div', { class: 'view' },
      e('h2', {}, 'We could not load problem statements.'),
      e('p', { class: 'lead' }, 'Check your connection, then try again.'),
      e('div', { class: 'actions' }, b('Try again', () => route(true)))));
    ui.message(error.message);
  }
}
