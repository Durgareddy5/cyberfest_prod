# CF 2027 — standalone static site

Static site plus one Vercel Function (`api/registration.js`). No build step. `index.html` is the root app at `/`.

```
index.html          page shell (fonts, React 18.3.1 from jsDelivr with unpkg fallback, SRI-pinned)
app/app.js          the full site: component templates (window.__COMPS), logic (window.__CLS)
                    and the small template runtime that mounts it into #app
assets/*.webp       bird emblem pieces (14), emblem, CBIT + DDC logos (lossless)
vercel.json         security headers (CSP etc.) and cache headers
```

Vercel compresses `app/app.js` on the fly, so it is kept readable in the repo.

## Editing notes

Edit the separate templates, styles, and logic in `src/`, then run `node tools/build.mjs` and commit its generated files. The bootstrap loads the application as a same-origin external script so the existing CSP applies. Keep the CDN fallback URLs and integrity hashes paired if React is updated.

## Registration database (Firebase Spark plan, set up in the browser)

Registration runs as a Vercel Function (`api/registration.js`) that writes to Firestore. Firebase stays on
the free **Spark** plan: do not upgrade to Blaze. Everything below is done in the Firebase and Vercel websites.

**Firebase console** (https://console.firebase.google.com)
1. **Create a project**, e.g. `cyberfest-2027`. Analytics is not needed. New projects start on Spark.
2. **Build → Firestore Database → Create database.** Edition: Standard. Location: **`asia-south1` (Mumbai)**
   (it cannot be changed later). Start in **production mode**.
3. **Firestore → Rules:** replace the editor contents with the contents of `firestore.rules` and click **Publish**.
   They block all direct browser access; only the server key below can read or write.
4. **Firestore → Data → Start collection:** collection `publicConfig`, document ID `payment`, fields:
   `enabled` (boolean) `false`, `qrImageUrl` (string) `/assets/registration-qr.jpg`,
   `payeeName` (string) the name on the UPI account. Registration stays closed until `enabled` is `true`.
5. **Project settings (gear) → Service accounts → Generate new private key.** A `.json` file downloads.
   It is a password to the whole database: never commit it, email it or paste it in chat.
   (The "Web API key" under General is not used: it cannot get past the deny-all rules.)

**Vercel dashboard** (https://vercel.com → project `cf-2027`)
6. **Settings → Environment Variables → Add:** key `FIREBASE_SERVICE_ACCOUNT`, value: open the downloaded
   `.json` in a text editor and paste its **entire** contents. Turn on **Sensitive**. Environments:
   Production and Preview. Save, then delete the downloaded file (or keep it only in a password manager).
7. **Deploy** the code with the usual preview workflow below. An environment variable added after a deployment only
   applies to new deployments: use **Deployments → ⋯ → Redeploy** if needed.

**Test, then open registration**
8. Open `<preview URL>/api/registration?operation=config`. You should see `{"open":false,...}`.
   A "temporarily unavailable" error means the key is missing or incomplete: check Vercel → the deployment → **Logs**.
9. Set `enabled` to `true` in Firestore, complete one test registration on the preview with a made-up 12-digit UTR
   and any screenshot, and confirm documents appear under `registrations`, `paymentReferences`, `paymentScreenshots`
   and `teamMembers`. Delete those test documents afterwards.
10. Release to production (below). Organisers open and close registration from `/organiser/`; setting `enabled` in Firestore also works.

Spark limits (per day: 50,000 reads, 20,000 writes) are far above what registration uses. If they were ever
exceeded, requests fail until the daily reset; there is never a charge. Functions run in Mumbai (`bom1`, set in
`vercel.json`) to stay close to the database.

## Login (Google sign-in)

`/login/` signs people in with Google through Firebase Authentication. The server (`api/me.js`) verifies
each sign-in and decides the role: an email in `ADMIN_EMAILS` is an organiser; a member of a registered team
goes to the team page (`/dashboard/`); a leader with an unpaid draft goes back to the payment step; anyone else
sees "not registered". Registration (`/registration/`) also starts with Google sign-in.

One-time setup:
1. **Firebase → Authentication → Sign-in method:** Google enabled.
2. **Firebase → Authentication → Settings → Authorized domains:** `cyberfest.in` and `www.cyberfest.in`.
   To test a Vercel preview, add that preview's exact domain too, and remove it afterwards.
3. **Vercel → Settings → Environment Variables:** `ADMIN_EMAILS` = organiser Google emails, comma-separated
   (Production and Preview). `FIREBASE_SERVICE_ACCOUNT` from the section above is also required.
   Changing the list takes effect on the next deployment (**Redeploy**).

The page loads Firebase from `login/auth.js`, a bundle generated from `src/auth.js` (which holds the public
web-app config). After changing `src/auth.js` or upgrading `firebase`, run `npm run build:auth` and commit the result.
Only `/login/`, `/registration/` and `/dashboard/` have the security-header exceptions that Google sign-in needs (see `vercel.json`).

## Protected preview (recommended before any production release)
The folder is linked to the Vercel project `cf-2027` (`.vercel/project.json`, not committed).
Vercel Authentication is on for all deployment URLs except custom domains, so a preview is only
viewable by signed-in members of the Vercel team.

```
npx vercel@latest deploy          # preview deployment, no --prod
```

The command prints a `*.vercel.app` preview URL. Share it only with team members, or create a
Shareable Link in the deployment's Share menu for a specific reviewer.

Note: the CSP does not allow the Vercel Toolbar (vercel.live), so preview comments are off.
Add `https://vercel.live` to `script-src`, `connect-src` and `frame-src` if you want them.

## Production
Only after the preview is approved:
```
npx vercel@latest deploy --prod
```
Making the site public means changing Project Settings → Deployment Protection, which is a
separate, deliberate decision.

## Before upgrading server packages

Vercel starts the API with Node's `require(esm)` feature switched off, so a package can work locally and still crash
every API on the live site (this happened with `firebase-admin` 14, which is why it is pinned to 13.10.0).
GitHub runs `npm run check:deploy` on every pull request into `main` (the "Vercel API check"): merge only when it
is green. After `npm install`-ing or upgrading a package you can run `npm run check:deploy` yourself first; it needs
no keys and never touches Firebase.
