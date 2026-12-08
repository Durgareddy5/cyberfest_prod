// "← Back" in the header of the login, registration, team and organiser pages.
// It returns to the previous page, and is shown only when that page is part of this site,
// so it never sends someone back to Google, a search result or an empty tab.
const back = document.querySelector('[data-back]');
let previous = null;
try { previous = document.referrer ? new URL(document.referrer) : null; } catch { previous = null; }
const fromThisSite = previous && previous.origin === location.origin && previous.pathname !== location.pathname;
if (back && fromThisSite && history.length > 1) {
  back.hidden = false;
  back.addEventListener('click', () => history.back());
}
