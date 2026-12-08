# Hackathon themes and problem statements

Organisers create **themes**. Each theme holds several **problem statements (PS)** and one **team capacity**. Confirmed Hackathon teams read the released themes, and the team leader picks one PS for the whole team.

**Capacity belongs to the theme, never to a PS.** A theme with capacity 10 and five PS takes at most 10 teams in total, whichever PS they choose. All 10 may choose the same PS.

## Data model (Firestore, server only)

Browsers cannot read or write Firestore ([firestore.rules](../firestore.rules) denies everything). Every change goes through the API and runs in a Firestore transaction. Code: [api/_problems.js](../api/_problems.js).

| Collection | Contents |
|---|---|
| `psThemes/{themeId}` | `draft` { name, description, order, statements[] } is what organisers edit and is never sent to teams. `published` is the same shape, copied from the draft by an explicit Publish; teams see it only while `released` is true. Also holds `publishedRevision`, `released`, `selectionOpen`, `allowChanges`, `capacity`, `occupied` (teams in the theme), `counts` { psId: teams } and `version` (bumped on every organiser change). |
| `psAllocations/{teamId}` | The team's one choice across all themes: `themeId`, `psId`, `source` (team or organiser), `chosenBy`, `reason`, `revision`. `teamId` is the registration ID (the leader's uid). |
| `psActivity/{auto}` | Append-only log written by the server in the same transaction as each change: action, actor, team, theme, PS, previous choice, reason and detail. No code path updates or deletes it. |

A statement is `{ id, title, description, requirements, deliverables, order }`. IDs are 1-24 letters, digits or dashes, upper-cased, and unique across every theme. All text is plain text; browsers set it with `textContent`, never as HTML. A theme holds at most 40 PS. Each draft/published version is capped at 400 KiB of UTF-8 JSON (text and structure together), leaving room for both copies and metadata below Firestore's 1 MiB document limit. Rejected increases change nothing; an older oversized draft can still be shortened incrementally.

## Rules the server enforces on every request

- **Who:** the signed-in email must be on a registration with `track: hackathon` and `status: confirmed`. Only the leader (registration ID = their uid, first member) may choose. CTF teams, unconfirmed or rejected teams, and people who are not on a team get a 403 with no content.
- **What teams see:** only `published` content of themes with `released: true`, plus places left. Drafts, per-PS counts, other teams' choices and organiser fields never leave the server. Unknown, unreleased and malformed theme or PS IDs all get the same 404.
- **Capacity:** a new team, or a team moving in from another theme, needs `occupied < capacity`. A team already in a full theme may switch to another PS in that theme, because occupancy does not change.
- **Concurrency:** the theme document is read inside the transaction, so when two teams race for the last place, one commits and the other retries, sees the theme full, and gets 409. A move to another theme takes the new place and frees the old one in one transaction; if it fails, the old choice is untouched.
- **Retries and stale pages:** a request for the choice already saved returns `unchanged` and takes no place. Every choice carries `current` (the choice the page showed) and `revision` (the published revision it read). If either is out of date, the server returns 409 and the page reloads.
- **Selection controls:** choosing needs `selectionOpen` on the target theme. Changing an existing choice also needs `selectionOpen` and `allowChanges` on the current theme. Closing selection keeps choices and visibility.
- **Organiser safety:** theme changes carry the `version` the organiser saw, and a mismatch returns 409. Capacity cannot go below `occupied`. A PS that teams chose cannot be removed or renamed, and a publish cannot drop it. A theme that teams chose cannot be withdrawn or deleted. Releasing needs a publish; opening selection needs a release.
- **Team removal:** removing a team (`/api/admin?operation=remove`, also used by "remove rejected teams") releases its allocation and decrements the theme in the same transaction, and writes `team-removed` to the log.

## Organiser flow (`/organiser/#ps`)

1. **New theme:** enter the name, description, display order and team capacity. The theme starts as a private draft.
2. **Add problem statements:** ID, title, description, requirements, deliverables and display order. Edits stay in the draft. **Preview draft** shows the draft exactly as teams would see it.
3. **Publish** copies the draft to the version teams read and increases the revision. Later draft edits stay hidden until the next publish, and every allocation survives a publish.
4. **Release to teams** makes the published theme visible. **Open selection** lets leaders choose. The checkbox decides whether leaders may change their choice while selection is open. **Close selection** stops choosing and keeps every choice and the theme visible.
5. The overview shows occupancy per theme, every confirmed Hackathon team with its choice, and the activity log. **Move…/Assign…** moves a team, assigns one, or clears its choice. It needs a reason and respects theme capacity, but not the selection window.
6. **Allocations CSV** exports team, reference, leader, theme, PS, who set it, reason and time. Cells are quoted, and cells that start with `= + - @`, a tab or a carriage return get a leading `'` ([organiser/csv.js](../organiser/csv.js)).

Admin operations: `GET /api/admin?operation=psOverview` and `POST /api/admin?operation=psThemeCreate | psThemeUpdate | psStatementSave | psStatementDelete | psPublish | psRelease | psSelection | psThemeDelete | psAssign`. Every one checks `ADMIN_EMAILS` on the server; the draft preview data comes only from `psOverview`.

## Team flow (`/dashboard/`, confirmed Hackathon teams)

- The team page shows a **Problem statement** section: the saved choice, then each released theme with places left, its selection state and its PS (expand for details).
- The leader sees **Choose** or **Switch** on each PS they may pick, or the reason they cannot (closed, full, choice final). A confirmation dialog says what changes, including a place given up in another theme, before anything is saved. Teammates see the saved choice and the same content, without buttons.
- After a save, the whole team sees the theme and PS. If the network fails, the page asks the server what is saved and reports that: it never claims a save it could not confirm, and it keeps showing the last saved choice.
- **Updates without reload:** the page polls `GET /api/problems` every 30 s while a theme's selection is open, otherwise every 60 s. It backs off ×1.5 while nothing changes and ×2 on errors, up to 5 minutes. It pauses while the tab is hidden or offline and stops after 30 minutes without change or activity. Each poll reads about 3 + (number of released themes) documents.

## Run the automated checks safely

These commands use only isolated Firebase demo projects. They need Node.js 22+ and Java 17+ on PATH. The first emulator run downloads Firebase tooling and emulator binaries.

~~~sh
git clone --branch PS-module --single-branch https://github.com/Durgareddy5/cyberfest_prod.git
cd cyberfest_prod
npm ci
node tools/run-problem-tests.mjs
npm run check:deploy
~~~

The PS suite starts and stops Auth/Firestore emulators on 9299/8280 and clears only demo-cyberfest-ps-test. It needs no service account or real login. If those ports are occupied, stop only the other PS test run before retrying.

Run the existing registration/payment/team regression checks separately:

~~~sh
# Terminal 1
npm run emulator
# Terminal 2, after All emulators ready
npm run test:api
~~~

These use demo-cyberfest-2027 on Auth 9199 and Firestore 8180. The suite clears only that demo project. Keep real participant data out of test fixtures.

For Windows PowerShell, enter an existing checkout with Set-Location -LiteralPath "C:\path\to\cyberfest_prod". Do not use CMD-only cd /d syntax. If Java is not found, set JAVA_HOME to the installed JDK directory and prepend "$env:JAVA_HOME\bin;" to $env:Path.

## Browser review with normal sign-in

The test-account selector, fake browser sign-in bundle, token-minting route, local seed script and local server copy are deliberately excluded from this branch. There is no shared test-account page or login bypass.

The committed npm start uses Firebase settings from .env/.env.local. It is a static preview without credentials; once credentials are supplied, the API operates on that Firebase project. Localhost alone does not mean emulator. For manual end-to-end review, use a dedicated test Firebase project and test Google accounts, following DEPLOY.md; configure the matching browser Firebase settings/auth domain and server ADMIN_EMAILS for that environment. Never commit service-account keys.

1. Run npm ci and npm start. Open http://localhost:5174/login/. Use normal Google sign-in; an organiser must be listed in the server-side ADMIN_EMAILS.
2. At /organiser/#ps, create a theme with capacity 2 and at least two PS. Save, edit and preview the draft. A confirmed Hackathon team must still see no content.
3. Publish the draft and confirm it stays hidden. Release it; the participant dashboard now shows it with selection closed.
4. Open selection. As a confirmed Hackathon team leader, expand a PS and confirm a choice. The team gets one allocation; the theme has one place left.
5. As a teammate, see the same saved choice without selection buttons. Pending-payment and CTF accounts cannot access PS content.
6. A second team choosing the same PS fills the theme, even though other PS have no selections. A third team is refused. An allocated team can switch inside the full theme without changing occupancy.
7. Switch to another theme. A successful move frees the old place; a failed move leaves the old choice intact.
8. Test Close selection and the allow-changes checkbox. Choices stay visible. Lowering capacity below occupancy, removing a chosen PS and withdrawing an occupied theme are refused.
9. Check readable PS IDs/titles in the organiser allocation table. Move or clear a team with a reason; inspect occupancy, activity and CSV. Removing a test team releases its place.
10. Check /__dev/, /__dev/token and /dev/index.html return 404 in the committed server and Vercel preview. Check narrow layouts and real Google popup/redirect behaviour on the preview before merging.

## Release and rollback notes

- Uses the existing Vercel APIs and Firebase Admin connection on Spark. No Cloud Functions, Storage, billing upgrade or extra runtime dependency is added.
- New collections (psThemes, psAllocations, psActivity) are created by the first organiser actions. Existing registration documents are not migrated. Keep browser Firestore rules set to deny all.
- Record the last known working deployment/commit before merging. The reviewed base was 2b43b611a5677809a1928fdafaab29b7b0e15078; verify which deployment actually serves production.
- Reverting the PR restores earlier UI/API code but does not undo Firestore choices or delete the new collections. Preserve them for review/recovery; no migration rollback is needed.
- Releasing content cannot make previously downloaded content secret again. Treat Release and Publish changes as deliberate organiser actions.

## Free-tier usage and remaining validation

No paid service is required, but free quotas still apply. Each dashboard poll reads roughly 3 + released-theme-count documents. With three released themes, 500 active pages polling every five minutes would use about 36,000 reads/hour; faster polling and other APIs add more. Firestore's free quota is 50,000 reads/day. Budget for the expected crowd instead of assuming any event fits: https://firebase.google.com/docs/firestore/quotas.

Polling backs off and pauses when hidden/offline. Prolonged timing/offline recovery and event-scale load still need dedicated browser/load testing. Real Google sign-in and a Vercel preview remain separate acceptance checks; emulator tests and local startup checks do not certify those environments.

Do not put real, unreleased problem statements in Git or static assets. Enter them through the organiser desk; unreleased content stays server-side in Firestore.
