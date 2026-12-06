# CyberFest 2027

CyberFest 2027 is a cybersecurity conclave hosted by the Digital Defence Club at CBIT, Hyderabad on 29–30 January 2027. The site includes CTF, Hackathon, workshops, the agenda, prizes, and registration information.

## Clone and run the website

Install Git and Node.js 22 LTS, then run:

```sh
git clone --branch feat/login-registration https://github.com/Durgareddy5/cyberfest_prod.git
cd cyberfest_prod
node tools/serve.mjs
```

Open [CyberFest locally](http://127.0.0.1:5174/). The site files come ready to serve. The basic preview needs no package install or Firebase account. Internet access is needed for the CDN assets. If port 5174 is busy, run `node tools/serve.mjs 4193` and open port 4193 instead. Press Ctrl+C to stop the server.

## Login, account creation, registration and participant payment

Start with [the complete walkthrough](docs/LOGIN-REGISTRATION.md). This PR includes the participant team/payment page because registration redirects there for the QR and UTR. The organiser admin UI is deferred; shared rules and regression tests retain the existing security fixes.

Sign-in, the participant team page (`/dashboard/`), the organiser panel (`/admin/`) and registration all talk to Firebase Authentication (email and password) and Firestore directly from the browser. There is no Cloud Function in this path, so it fits the free Spark plan. Access is enforced only by `firestore.rules`; see [docs/PORTAL-PLAN.md](docs/PORTAL-PLAN.md).

You need Java 21 or newer (`java -version`). In one terminal:

```sh
npx --yes firebase-tools@15.37.0 emulators:start --project demo-cyberfest-2027 --only auth,firestore
```

When it says **All emulators ready**, in a second terminal:

```sh
node tools/seed-portal.mjs --config-only
node tools/serve.mjs 5180 --emulators
```

Open [sign-in](http://127.0.0.1:5180/login/). The recommended --config-only seed preserves data and creates no accounts; create your own account through the page. The plain seed command resets accounts and teams and is only for an intentional fresh demo. New accounts you create need their email confirmed: open the link that the Auth emulator prints in the first terminal, or use the [Auth emulator UI](http://127.0.0.1:4407/auth). Data lives in the [Firestore emulator UI](http://127.0.0.1:4407/firestore) and is wiped when the emulators stop; run the seed again after restarting them.

`--emulators` only widens the local Content-Security-Policy so the page can reach the emulators on 127.0.0.1. The Auth emulator uses port 9099 and Firestore 8180.

Security-rules tests (one-time `npm --prefix dev ci`, then):

```sh
npx --yes firebase-tools@15.37.0 emulators:exec --config firebase.rules-test.json --only firestore --project demo-cf27-rules-test "npm --prefix dev run test:rules"
```

On Windows, if PowerShell blocks the npm scripts, use `npm.cmd` and `npx.cmd`.

### Registration and payment walkthrough (Windows CMD)

Everything below runs locally against the emulators (Spark-safe: no Cloud Functions, no Storage, no payment gateway). Open two Command Prompt windows in the repo folder.

Window 1, start the emulators and leave it running:

```bat
npx.cmd --yes firebase-tools@15.37.0 emulators:start --project demo-cyberfest-2027 --only auth,firestore
```

Window 2, after **All emulators ready**:

```bat
node tools\seed-portal.mjs --config-only
node tools\serve.mjs 5180 --emulators
```

`--config-only` opens registration and **local test payments** (`publicConfig/portal`: `registrationOpen: true`, `paymentEnabled: true`, test payee) and keeps every account, team and UTR already in the emulators. Use plain `node tools\seed-portal.mjs` only when you want the fake seed data: it **wipes** the emulators first.

1. **Create an account.** Open http://127.0.0.1:5180/login/ → **Create account** → email + password (8+ characters).
2. **Confirm the email.** The emulator sends no real email. Open the `verifyEmail` link printed in window 1, or in the [Auth emulator UI](http://127.0.0.1:4407/auth) edit the user and tick *Email verified*. Back on the sign-in page press **I've confirmed it**.
3. **Register the team.** http://127.0.0.1:5180/registration/ → track → team name and size → member details → review → **Register team**. The team is saved once (team, private contacts, reserved reference and your user link in one batch) and you land on your team page at `/dashboard/#payment`.
4. **Pay.** The Payment section shows the amount (₹500 × team size), the payee and a QR. Locally this is `assets/registration-test-qr.svg`, labelled **Test QR — do not pay**; on the real site it is `assets/registration-qr.jpg`.
5. **Submit the UTR.** Enter the 12-digit UTR and press **Submit payment reference**. The team update (`status: pending_verification`) and the UTR reservation (`utrs/{utr}`) are written in one batch, so both happen or neither does.
6. **Acknowledgement.** The page shows *Payment reference received* with the registration reference (e.g. `CF27-C-XXXXXX`) and the UTR, and says that organisers still have to verify the payment. Nothing is confirmed automatically: only an authorised admin in the follow-up organiser UI (after checking the UTR and amount against the receiving account) sets `confirmed`.

Expected results: reloading `/registration/` or `/dashboard/` afterwards shows the same team and pending UTR (no second team, no second claim); a second team entering the same UTR sees *This UTR is already on record*; a UTR that is not 12 digits is refused in the form.

**Pause or resume local payments** (keeps all data): `node tools\seed-portal.mjs --config-only --payments-off`, then `node tools\seed-portal.mjs --config-only`. Reload the team page after switching. While paused the QR and UTR form are hidden and Firestore rules refuse any UTR report. On the real project the follow-up admin panel (Admin → Settings → payment) changes this flag; never run the seed script against it (it only talks to `127.0.0.1` anyway).

Troubleshooting:

- **"Registration isn't open yet" / "Payment is paused right now" locally**: the emulators were started fresh, so `publicConfig/portal` is missing or has payment off. Run `node tools\seed-portal.mjs --config-only` and reload.
- **"Payment is unavailable right now. Refresh the payment details…"**: that text belongs to the old registration page, which called `/api/registration` (a Cloud Function that is not deployed and is not used any more). You are running an old checkout or an old deployment; use this version, where payment lives on the team page.
- **Page keeps showing an old screen**: the local server sends `Cache-Control: no-cache`; do a hard reload (Ctrl+F5). After restarting the emulators, sign out and in again, because old accounts are gone.
- **Sign-in or Firestore calls blocked**: start the server with `--emulators` and use `127.0.0.1` (not a LAN address), so the page connects to the emulators.
- **QR not showing**: check http://127.0.0.1:5180/assets/registration-test-qr.svg loads; the page shows an error under the QR if the image fails.
- Emulator data disappears when window 1 stops. After a restart, create the accounts again and run `node tools\seed-portal.mjs --config-only`.

### Before launch

This branch is for local review. Production Firebase configuration remains unset. Configure the real project on Spark, enable email/password Auth, authorise the domain, review/deploy the shared security rules, bootstrap authorised organisers and verify a protected preview before release. The organiser admin UI is a follow-up PR; this branch provides account creation, team registration and participant QR/UTR submission only. Existing legacy registrations, if any, need a reviewed migration.

The old Cloud Function is retained for reference, but the browser flow uses direct Firebase SDK writes. No functions or Storage deployment is needed.

## Make changes

- Edit templates, styles, and behavior in `src/`. Schedule lives in `src/Schedule.html`, `src/Schedule.css`, and `src/Schedule.js`.
- Edit the registration screen in `registration/` and the portal in `portal/`, `login/`, `dashboard/` and `admin/` (plain ES modules, no build). Shared validation lives in `functions/registration-rules.js`; the same limits are enforced in `firestore.rules`. The Firebase SDK is bundled into `vendor/firebase.js` by `npm --prefix dev run vendor` (version pinned in `dev/package.json`).
- Run `node tools/build.mjs` to regenerate `index.html`, the scripts in `app/`, and the browser copy of the registration rules.
- Refresh the preview and commit the source and generated files together. No dependency install or build is needed to serve a fresh clone.

Vercel serves the repository root using the existing static configuration. See [DEPLOY.md](DEPLOY.md) for the preview and release workflow.
