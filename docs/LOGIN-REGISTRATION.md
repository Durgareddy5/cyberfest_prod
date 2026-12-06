# Login, registration and payment test guide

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


## Scope and prerequisites

Install Node.js 22 and Java 21+. Clone feat/login-registration from Durgareddy5/cyberfest_prod. The checked-in SDK needs no package installation to run the pages. Keep both CMD windows open. Use a new test email and a password of at least eight characters. For immediate registration after verification, start at http://127.0.0.1:5180/login/?mode=create&next=%2Fregistration%2F .

Account creation is separate from team registration: a verified account with no team sees the registration action on the participant page. CTF allows 1–3 participants; Hackathon 3–5; the lead counts toward team size. Roster emails must be distinct and phones exactly ten digits. Payment pending is not payment confirmed.

This PR includes the participant dashboard needed for QR/UTR submission, plus shared Firestore rules/tests. It excludes the organiser admin UI, deployment, live Firebase configuration and dependencies on paid services. Do not expect /admin/ to work in this branch; admin sign-in destinations are reserved for the follow-up PR.

## Additional tests

- Incorrect password: generic credential error.
- Duplicate account email: existing-account error.
- Unverified account: cannot register; confirmation button waits for verification.
- Forgot password: generic acknowledgement; open emulator reset link and try the new password.
- After sign-out, registration redirects to login; after sign-in it recovers the team.
- Cross-tab sign-out removes private team data.
- Duplicate member emails, invalid team size and invalid phones are rejected.
- Direct browser reads cannot access other teams or grant admin rights.

Automated rules tests use a separate project/port and clear only test fixtures:

    npm --prefix dev ci
    npx --yes firebase-tools@15.37.0 emulators:exec --config firebase.rules-test.json --only firestore --project demo-cf27-rules-test "npm --prefix dev run test:rules"

## Real QR verification (6 December 2026)

https://www.cyberfest.in/assets/registration-qr.jpg returned HTTP 200, image/jpeg, 28,856 bytes. Its SHA-256 exactly matches the local asset: 8f5733759ffe29d1d6e1b3729d5a4806b5fde7da18a9b20a90264f4efeaef088. The printed merchant label is CBITSTUDENTACTIVITIES. The production selector in dashboard/dashboard.js uses this JPG; localhost selects the test SVG. The deployment ignore file excludes the test SVG and retains the real JPG.

This proves the image is publicly hosted and correctly referenced in source. It does not verify its decoded UPI destination, account ownership, scanner compatibility or settlement. No money was transferred. The new portal is not live-ready: portal/config.js still has production=null; real Firebase configuration, rules, authorised domains and an end-to-end Vercel preview remain required.
