// How a Hackathon theme and its problem statements look to teams. Used by the team page and by the organiser
// preview, so organisers see drafts exactly as teams will. All text is set with textContent: never HTML.

export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false && child !== ''));
  return node;
}

export const placesText = (theme) => {
  if (theme.remaining <= 0) return `Full · ${theme.capacity} of ${theme.capacity} places taken`;
  return `${theme.remaining} of ${theme.capacity} place${theme.capacity === 1 ? '' : 's'} left`;
};

export const selectionText = (theme) => {
  if (!theme.selectionOpen) return 'Selection closed';
  return theme.allowChanges ? 'Selection open · changes allowed' : 'Selection open · choices are final';
};

function block(label, text) {
  if (!text) return null;
  return el('div', { class: 'ps-block' }, el('h5', {}, label), el('p', { class: 'ps-text' }, text));
}

// The theme meter shows the share of places taken: it is data, not decoration.
function meter(theme) {
  const taken = Math.max(0, theme.capacity - theme.remaining);
  const share = theme.capacity ? Math.min(1, taken / theme.capacity) : 1;
  return el('div', { class: `ps-meter${theme.remaining <= 0 ? ' is-full' : ''}`, 'aria-hidden': 'true' }, el('i', { style: `--share:${share}` }));
}

// theme: { id, name, description, capacity, remaining, selectionOpen, allowChanges, statements: [...] }
// options.chosen: psId saved for this team in this theme; options.action(statement) returns a control or null;
// options.open: Set of statement IDs whose details are open; options.headingLevel: 3 or 4.
export function themeSection(theme, { chosen = null, action = null, open = new Set(), headingLevel = 3 } = {}) {
  const headingId = `ps-theme-${theme.id}`;
  const statements = el('ul', { class: 'ps-list', 'aria-label': `Problem statements in ${theme.name}` },
    theme.statements.map((statement) => {
      const details = el('details', { class: 'ps-item', 'data-ps': statement.id, open: open.has(statement.id) },
        el('summary', {},
          el('span', { class: 'ps-id' }, statement.id),
          el('span', { class: 'ps-title' }, statement.title),
          chosen === statement.id ? el('span', { class: 'tag ps-chosen-tag' }, 'Your choice') : null),
        el('div', { class: 'ps-body' },
          el('p', { class: 'ps-text' }, statement.description),
          block('Requirements', statement.requirements),
          block('Deliverables', statement.deliverables),
          action ? action(statement) : null));
      return el('li', {}, details);
    }));
  return el('section', { class: 'ps-theme', 'aria-labelledby': headingId, 'data-theme': theme.id },
    el('div', { class: 'ps-theme-head' },
      el(`h${headingLevel}`, { id: headingId }, theme.name),
      el('p', { class: `ps-state${theme.selectionOpen ? ' is-open' : ''}` }, selectionText(theme))),
    theme.description ? el('p', { class: 'ps-text ps-theme-text' }, theme.description) : null,
    el('div', { class: 'ps-places' }, meter(theme), el('p', {}, placesText(theme))),
    statements);
}
