# Add theme-based hackathon problem statements with shared team slots

## Problem and resulting behaviour

Confirmed Hackathon teams previously had no complete theme-based PS release and selection flow. This change adds an organiser-managed draft/publish/release process and lets each team leader choose one released PS for the whole team.

Capacity belongs to the **theme**, not an individual PS. Example: a theme with five PS and 20 slots accepts at most 20 teams across all five combined; all 20 may choose the same PS.

## Organiser flow

1. Open /organiser/#ps and create a theme: name, description, display order and team capacity.
2. Add/edit PS IDs, titles, descriptions, requirements, deliverables and order. Preview the draft without exposing it to participants.
3. **Publish draft** creates a published revision, still hidden until **Release to teams**.
4. **Release to teams** makes the published content readable to confirmed Hackathon teams. **Open selection** separately permits leaders to choose.
5. Close selection without hiding content or losing saved choices. Toggle whether leaders may change their choices while selection is open.
6. Inspect occupancy, allocations and activity. Assign/move/clear a team's choice with a required reason; export allocations as a CSV with formula protection.

Theme changes carry a version. Capacity cannot drop below current occupancy. Chosen PS cannot be removed/renamed, and occupied themes cannot be withdrawn/deleted. Removing a registration releases its PS slot in the same transaction.

## Participant flow

- A confirmed Hackathon team sees published, released themes, remaining theme slots, selection state and full PS details.
- Only the leader can choose or change a PS, behind a confirmation dialog. Teammates see the same saved allocation without selection controls.
- There is one allocation per team across all themes. A same-theme switch preserves occupancy; a cross-theme switch takes the new place and frees the old place atomically.
- Stale current selections/revisions return 409. Duplicate/retried selections do not consume extra slots. If saving fails, the previous allocation survives.
- Dashboard polling starts at 30 seconds while selection is open / 60 seconds otherwise, backs off to five minutes, pauses hidden/offline and stops after prolonged inactivity.

## Security and data integrity

- Every endpoint validates Firebase ID tokens on the server. Organiser operations require ADMIN_EMAILS; PS access requires membership in a confirmed Hackathon registration, and selection additionally requires the leader.
- Drafts, unreleased content, other teams' choices and organiser-only fields are omitted from participant responses. Guessed/unreleased IDs do not reveal PS content.
- Existing Firestore rules still deny all direct browser access. Server transactions update the allocation, theme counters and activity together.
- Competing teams cannot both take the last slot; concurrent retries from one leader consume one slot.
- Plain-text rendering avoids injecting organiser content as HTML. CSV values are quoted and protected against spreadsheet formulas.
- Emulator configuration requires both Auth and Firestore emulator settings with a demo project; credentials and real PS content are not added to Git.

## Review fixes included

1. Fixed organiser allocation cells printing an HTMLSpanElement object instead of the PS ID/title by flattening element children.
2. Added a 400 KiB UTF-8 JSON budget per draft/published version. Both versions share one Firestore document; this reserves room under its 1 MiB limit. Oversized edits/publishing now receive a clear 400 instead of a generic 503. Existing oversized drafts may be shortened incrementally.
3. Added regression cases for 40 brief PS, aggregate size rejection without data changes, Unicode byte size, and recovery of older oversized drafts.

## Test-account page explicitly excluded

The private test-account page, fake sign-in bundle, token-minting shortcut, seed-local script, local emulator config and local server copy are **not committed or pushed**. Their paths are ignored locally and excluded from Vercel packaging as defence in depth.

The committed server contains no /__dev/token handler or test-account login shortcut. HTTP checks confirmed 404 for /__dev/, /__dev/token, /dev/index.html and /dev/auth-emulator.js. The normal Google login bundle is unchanged.

Automated API test fixtures remain in tools/test-problems.mjs; they run only against an isolated demo emulator project and are not a publicly served account page.

## Run and test this branch

Requirements: Node.js 22+ and Java 17+ on PATH.

~~~sh
git clone --branch PS-module --single-branch https://github.com/Durgareddy5/cyberfest_prod.git
cd cyberfest_prod
npm ci
node tools/run-problem-tests.mjs
npm run check:deploy
~~~

The PS suite starts/stops Auth 9299 and Firestore 8280, clearing only demo-cyberfest-ps-test. No real Firebase key or Google account is needed.

Existing API regression suite:

~~~sh
# Terminal 1
npm run emulator
# Terminal 2, after All emulators ready
npm run test:api
~~~

This clears only demo-cyberfest-2027 (Auth 9199, Firestore 8180).

For a normal browser preview, npm start serves http://localhost:5174/. Its APIs use the Firebase project configured in .env/.env.local; it is not automatically an emulator. Use a dedicated test Firebase project with matching browser Auth configuration, real test Google accounts and server ADMIN_EMAILS for manual review. See docs/PROBLEM-STATEMENTS.md and DEPLOY.md for the full setup/acceptance walkthrough. Keep service-account keys server-side and out of Git.

## Validation completed

- **41/41 PS emulator checks passed**: permissions, draft secrecy, direct Firestore denial, shared capacity, final-slot races, concurrent duplicate submissions, stale pages/revisions, switches, selection locks, organiser safeguards, reassignment, team removal, activity/counters, CSV escaping and the new size-boundary cases.
- **30/30 existing API regression checks passed**: registration, UTR/screenshot reporting, team access and organiser payment management.
- **All five Vercel API startup probes passed**, including /api/problems, with require(esm) disabled and a clean production dependency installation.
- JavaScript syntax checks and git diff --check passed.
- Local browser verification covered theme creation/editing, capacity changes, PS editing, draft preview, publishing, release, leader confirmation/save and teammate read-only access. Narrow layouts were inspected during the review.
- The corrected allocation cell was rechecked in the browser through assign/clear actions: readable PS ID/title, no object text and no console errors.
- Committed-server HTTP smoke checks: homepage/login/dashboard/organiser 200; signed-out /api/problems 401; private test routes/assets/configs 404.

## Deployment, free tier and remaining acceptance checks

- Reuses the existing Vercel API/Firebase Admin architecture. No Cloud Functions, Storage, billing upgrade or new runtime dependency is introduced. package.json and package-lock.json are unchanged from main; PS tests use direct Node commands.
- New collections: psThemes, psAllocations and psActivity. No existing registration migration is required; collections are created when organisers use the module.
- Spark quotas still apply. Each poll reads about 3 + released-theme-count documents. At three themes, 500 active pages polling every five minutes would use roughly 36,000 reads/hour before other API traffic. Budget for the expected event usage; do not assume all traffic fits within the 50,000 daily free reads.
- Real Google login on the target host, a Vercel preview, prolonged polling/offline behaviour and event-scale load remain separate checks before production approval. Local startup probes are not an end-to-end deployment test.
- Record the actual last working production deployment before merging. Base main at preparation time: 2b43b611a5677809a1928fdafaab29b7b0e15078.
- Rollback: revert this PR/redeploy the previous version. This restores code but does not delete Firestore choices or the new collections; preserve them for investigation/recovery.
- This PR does not merge or deliberately promote a production deployment. Existing Git/Vercel automation may create a preview for the branch.
