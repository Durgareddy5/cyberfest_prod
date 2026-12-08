// Hackathon problem statements on the team page. The server (/api/problems) decides everything: who may see them,
// what is released, places left, and whether this person (the team leader) may choose.
//
// Updates arrive without a reload by modest polling: every 30 s while a theme's selection is open (60 s otherwise),
// slowing to 5 minutes while nothing changes or the server fails, paused while the tab is hidden or offline, and
// stopped after 30 minutes without change or activity (it resumes when the person comes back to the tab).
import { el, themeSection } from '/dashboard/problems-view.js';

const OPEN_DELAY = 30_000;
const CLOSED_DELAY = 60_000;
const MAX_DELAY = 300_000;
const IDLE_STOP = 30 * 60_000;
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

let active = null;

// Shows the section inside `container` and keeps it current. Returns a function that stops it.
export function mountProblems(container, { api, post, onSignedOut }) {
  active?.stop();
  const state = {
    data: null, text: '', busy: false, stopped: false, timer: 0, delay: CLOSED_DELAY,
    lastFetch: 0, lastActivity: Date.now(), open: new Set(), status: '', statusError: false, done: '',
  };
  const section = el('section', { class: 'ps', 'aria-labelledby': 'ps-heading' });
  const heading = el('h3', { class: 'ps-heading', id: 'ps-heading', tabindex: '-1' }, 'Problem statement');
  const status = el('p', { class: 'ps-status', role: 'status', 'aria-live': 'polite' });
  const body = el('div', { class: 'ps-content' }, el('p', { class: 'ps-intro' }, 'Loading problem statements…'));
  section.append(heading, status, body);
  container.replaceChildren(section);

  function setStatus(text = '', error = false) {
    state.status = text;
    state.statusError = error;
    status.textContent = text;
    status.classList.toggle('is-error', error);
  }

  // ---- Rendering ---------------------------------------------------------------------------------------

  function savedPanel(data) {
    const s = data.selection;
    if (!s) {
      return el('div', { class: 'ps-saved is-empty' },
        el('h4', {}, 'Your team\'s problem statement'),
        el('p', { class: 'ps-saved-choice' }, 'Not chosen yet'),
        el('p', {}, data.leader
          ? 'As team leader, you choose one problem statement for your whole team.'
          : 'Your team leader chooses one problem statement for the team. It appears here once it is saved.'));
    }
    if (s.unavailable) {
      return el('div', { class: 'ps-saved' },
        el('h4', {}, 'Your team\'s problem statement'),
        el('p', {}, 'Your team has a saved choice, but its details are not available right now. Contact the organisers.'));
    }
    return el('div', { class: 'ps-saved' },
      el('h4', {}, 'Your team\'s problem statement'),
      el('p', { class: 'ps-saved-choice' }, el('span', { class: 'ps-id' }, s.psId), s.title),
      el('p', {}, `Theme: ${s.themeName}`),
      el('p', {}, `${s.byOrganiser ? 'Set by the organisers' : `Saved by ${s.chosenBy || 'your team leader'}`}${s.savedAt ? ` · ${dateTime.format(new Date(s.savedAt))}` : ''}`));
  }

  // What the leader can do with one statement, and why not when they cannot.
  function action(theme, statement) {
    const data = state.data;
    const s = data.selection?.unavailable ? null : data.selection;
    if (!data.leader) return null;
    if (s && s.themeId === theme.id && s.psId === statement.id) return el('div', { class: 'ps-pick' }, el('p', { class: 'hint' }, 'This is your team\'s choice.'));
    const savedTheme = s ? data.themes.find((t) => t.id === s.themeId) : null;
    let reason = '';
    if (!theme.selectionOpen) reason = 'Selection is closed for this theme.';
    else if (s && savedTheme && (!savedTheme.selectionOpen || !savedTheme.allowChanges)) reason = 'Your team\'s choice is final.';
    else if (theme.remaining <= 0 && s?.themeId !== theme.id) reason = 'This theme is full.';
    if (reason) return el('div', { class: 'ps-pick' }, el('p', { class: 'hint' }, reason));
    return el('div', { class: 'ps-pick' },
      el('button', { type: 'button', class: 'action', 'data-key': `choose-${statement.id}`, onclick: () => confirmChoice(theme, statement) },
        s ? `Switch to ${statement.id}` : `Choose ${statement.id}`));
  }

  function render() {
    const data = state.data;
    if (!data) return;
    // Keep focus and open statements across updates.
    const inside = section.contains(document.activeElement) ? document.activeElement : null;
    const focusedKey = inside?.dataset.key;
    const focusedPs = inside?.closest('.ps-item')?.dataset.ps;
    body.querySelectorAll('.ps-item[open]').forEach((item) => state.open.add(item.dataset.ps));
    body.querySelectorAll('.ps-item:not([open])').forEach((item) => state.open.delete(item.dataset.ps));

    const parts = [];
    if (state.done) parts.push(el('p', { class: 'ps-done', tabindex: '-1', role: 'status' }, state.done));
    parts.push(savedPanel(data));
    if (!data.themes.length) {
      parts.push(el('p', { class: 'ps-intro' }, 'Problem statements have not been released yet. This page updates on its own when they are.'));
    } else {
      parts.push(el('p', { class: 'ps-intro' }, data.leader
        ? 'Read each theme, then choose one problem statement. Places are shared by all problem statements in a theme.'
        : 'Places are shared by all problem statements in a theme. Your team leader makes the choice.'));
      const chosen = data.selection?.unavailable ? null : data.selection;
      parts.push(el('div', { class: 'ps-themes' }, data.themes.map((theme) => themeSection(theme, {
        chosen: chosen?.themeId === theme.id ? chosen.psId : null, open: state.open, headingLevel: 4,
        action: (statement) => action(theme, statement),
      }))));
    }
    body.replaceChildren(...parts);
    if (focusedKey) body.querySelector(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
    else if (focusedPs) body.querySelector(`.ps-item[data-ps="${CSS.escape(focusedPs)}"] summary`)?.focus();
  }

  function refused(error) {
    // Not a confirmed Hackathon team (or no longer): show the server's reason and nothing else.
    state.data = null;
    body.replaceChildren(el('p', { class: 'ps-intro' }, error.message));
    stopPolling();
  }

  // ---- Loading and polling -----------------------------------------------------------------------------

  async function fetchView() {
    state.lastFetch = Date.now();
    const data = await api('/api/problems');
    const text = JSON.stringify(data);
    const changed = text !== state.text;
    state.text = text;
    state.data = data;
    return changed;
  }

  function delayBase() {
    return state.data?.themes.some((t) => t.selectionOpen) ? OPEN_DELAY : CLOSED_DELAY;
  }

  function stopPolling() {
    clearTimeout(state.timer);
    state.timer = 0;
  }

  function schedule() {
    stopPolling();
    if (state.stopped || document.visibilityState !== 'visible' || !navigator.onLine) return;
    if (Date.now() - state.lastActivity > IDLE_STOP) { setStatus('Updates paused. Come back to this tab to see the latest.'); return; }
    state.timer = setTimeout(tick, state.delay);
  }

  async function tick() {
    if (state.stopped) return;
    // Never redraw under an open confirmation or a save in progress; try again shortly.
    if (state.busy || dialog.open) { state.timer = setTimeout(tick, 5_000); return; }
    try {
      const changed = await fetchView();
      if (changed) {
        state.delay = delayBase();
        state.lastActivity = Date.now();
        render();
        setStatus(`Updated ${dateTime.format(new Date())}.`);
      } else {
        state.delay = Math.min(MAX_DELAY, Math.round(state.delay * 1.5));
      }
    } catch (error) {
      if (error.status === 401) { onSignedOut?.(); return; }
      if (error.status === 403) { refused(error); return; }
      state.delay = Math.min(MAX_DELAY, state.delay * 2);
      setStatus('Could not check for updates. Trying again shortly.', true);
    }
    schedule();
  }

  async function first() {
    try {
      await fetchView();
      state.delay = delayBase();
      render();
      schedule();
    } catch (error) {
      if (error.status === 401) { onSignedOut?.(); return; }
      if (error.status === 403) { refused(error); return; }
      body.replaceChildren(el('p', { class: 'ps-intro' }, 'Problem statements could not load.'),
        el('button', { type: 'button', class: 'action secondary', onclick: () => { body.replaceChildren(el('p', { class: 'ps-intro' }, 'Loading problem statements…')); first(); } }, 'Try again'));
      setStatus(error.message, true);
    }
  }

  function resume() {
    if (state.stopped || document.visibilityState !== 'visible' || !navigator.onLine) { stopPolling(); return; }
    state.lastActivity = Date.now();
    if (Date.now() - state.lastFetch > 15_000) { state.delay = delayBase(); stopPolling(); tick(); }
    else schedule();
  }
  const onVisibility = () => { if (document.visibilityState === 'visible') resume(); else stopPolling(); };
  const onOnline = () => { setStatus(''); resume(); };
  const onOffline = () => { stopPolling(); setStatus('You are offline. Updates are paused.', true); };
  const onActivity = () => {
    const wasIdle = Date.now() - state.lastActivity > IDLE_STOP;
    state.lastActivity = Date.now();
    if (wasIdle) resume();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  section.addEventListener('click', onActivity);
  section.addEventListener('keydown', onActivity);

  // ---- Choosing ----------------------------------------------------------------------------------------

  const dialog = el('dialog', { class: 'ps-dialog', 'aria-labelledby': 'ps-dialog-title' });
  document.body.append(dialog);

  function confirmChoice(theme, statement) {
    const data = state.data;
    const current = data.selection && !data.selection.unavailable ? data.selection : null;
    const lines = [el('p', {}, `Theme: ${theme.name}`)];
    if (current) {
      lines.push(el('p', {}, current.themeId === theme.id
        ? `This replaces ${current.psId} · ${current.title}. Your team keeps its place in this theme.`
        : `This replaces ${current.psId} · ${current.title}. Your team's place in ${current.themeName} is given up.`));
    } else {
      lines.push(el('p', {}, theme.remaining <= 1 ? 'This takes the last place in this theme.' : `This takes one of ${theme.remaining} places left in this theme.`));
    }
    lines.push(el('p', {}, theme.allowChanges ? 'You can change it while selection stays open.' : 'Once saved, this choice is final.'));
    const cancel = el('button', { type: 'submit', class: 'action secondary', value: 'cancel', formnovalidate: true }, 'Cancel');
    dialog.replaceChildren(el('form', { method: 'dialog' },
      el('h2', { id: 'ps-dialog-title' }, `Choose ${statement.id} · ${statement.title}?`),
      ...lines,
      el('div', { class: 'ps-dialog-actions' }, cancel,
        el('button', { type: 'submit', class: 'action', value: 'ok' }, current ? 'Save the new choice' : 'Save this choice'))));
    dialog.returnValue = '';
    dialog.onclose = () => {
      if (dialog.returnValue === 'ok') save(theme, statement, current);
      else body.querySelector(`[data-key="choose-${CSS.escape(statement.id)}"]`)?.focus();
    };
    dialog.showModal();
    cancel.focus();
  }

  async function save(theme, statement, current) {
    if (state.busy) return;
    state.busy = true;
    state.done = '';
    section.setAttribute('aria-busy', 'true');
    body.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    setStatus('Saving your choice…');
    const target = { themeId: theme.id, psId: statement.id };
    try {
      const result = await post('/api/problems?operation=choose', {
        themeId: theme.id, psId: statement.id, revision: theme.revision,
        current: current ? { themeId: current.themeId, psId: current.psId } : null,
      });
      if (result.state === 'ok') { state.data = result; state.text = ''; } else await fetchView();
      announceSaved();
    } catch (error) {
      if (error.status === 401) { onSignedOut?.(); return; }
      const network = !error.status || error.name === 'TimeoutError' || error instanceof TypeError || error.status >= 500;
      // The request may or may not have reached the server: only what the server now says counts.
      try {
        await fetchView();
        const s = state.data.selection;
        if (network && s && s.themeId === target.themeId && s.psId === target.psId) announceSaved();
        else {
          state.done = '';
          render();
          setStatus(network
            ? 'Not saved: the server could not be reached. Your team\'s saved choice is unchanged.'
            : `Not saved: ${error.message} Your team's saved choice is unchanged.`, true);
        }
      } catch {
        // Nothing could be confirmed: keep showing the last choice the server reported.
        render();
        setStatus('Could not reach the server, so this choice may not have been saved. Your team\'s last saved choice is shown. Check again when you are back online.', true);
      }
    } finally {
      state.busy = false;
      section.removeAttribute('aria-busy');
      state.delay = delayBase();
      schedule();
    }
  }

  function announceSaved() {
    const s = state.data.selection;
    state.done = `Saved. Your team's problem statement is ${s.psId} · ${s.title} (${s.themeName}). Everyone on your team now sees it.`;
    render();
    setStatus('');
    body.querySelector('.ps-done')?.focus();
  }

  const instance = {
    stop() {
      state.stopped = true;
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      dialog.remove();
      if (active === instance) active = null;
    },
  };
  active = instance;
  first();
  return instance.stop;
}
