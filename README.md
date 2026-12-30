# CyberFest 2027

CyberFest 2027 is a cybersecurity conclave hosted by the Digital Defence Club at CBIT, Hyderabad on 29–30 January 2027. The site includes CTF, Hackathon, workshops, the agenda, prizes, and registration information.

## Clone and run the website

Install Git and Node.js 22 LTS, then run:

```sh
git clone https://github.com/Kritt29/cf-2027.git
cd cf-2027
npm start
```

Open [CyberFest locally](http://localhost:5174/). The site files come ready to serve. The basic preview needs no package install or Firebase account. Internet access is needed for the CDN assets. If port 5174 is busy, run `npm start -- 4193` and open port 4193 instead. Press Ctrl+C to stop the server.

## How registration and the team page work

Teams register and check their status with Google sign-in. Organisers are the Google accounts listed in `ADMIN_EMAILS`.

1. **Register** (`/registration/`): the team leader signs in with Google and is always member 1. They choose a track, enter the team and each member's Google account email, and review.
2. **Payment step**: the team is saved as a private draft and its members are reserved for 60 minutes. The leader pays with the QR and submits the 12-digit UTR with a screenshot of the payment. Only then is the team registered. Unpaid drafts never count and are discarded when registration closes.
3. **Team page** (`/dashboard/`): any member logs in. While the payment is under verification they see only the track, status and reference. After an organiser verifies the payment (status `confirmed`) the full team page opens. If the payment is rejected, members see the reason and may submit a corrected UTR and screenshot while registration is open.
4. **Organiser desk** (`/organiser/`): organisers log in with the same button. They see every registered team (never drafts), compare each UTR and screenshot with the accounts statement, then confirm (onboard) or reject with a reason, one team at a time. They also open and close registration, remove a team, remove all still-rejected teams after closing, and export the shown teams as a teams CSV or a members CSV.

Each person can be on only one team, across CTF and Hackathon. The server enforces this, the 60-minute reservation and unique UTRs inside Firestore transactions. Browsers cannot read or write Firestore directly: [firestore.rules](firestore.rules) denies all client access, and every request goes through the API in [api/](api/).

- In Firestore, `publicConfig/payment` holds `enabled` (Boolean), `payeeName` (String) and `qrImageUrl` (String). The organiser desk's Open/Close switch sets `enabled`. Closing stops new teams, edits and payments and deletes unpaid drafts, while submitted payments can still be verified.
- `privateConfig/whatsapp` holds `url`, the WhatsApp group invite set on the organiser desk. The API returns it only to members of teams whose payment is submitted or verified.
- Payment screenshots are kept in `paymentScreenshots/<registration id>` (a JPG of at most 600 KB, shrunk in the browser).
- See [DEPLOY.md](DEPLOY.md) for the one-time setup, done entirely in the Firebase and Vercel websites.

### Try it locally

Create `.env` in the project folder (never committed) with `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` copied from the service account key (keep the private key in double quotes) and `ADMIN_EMAILS=you@gmail.com`. Then run `npm install` and `npm start`, and open http://localhost:5174/login/ or http://localhost:5174/registration/. This uses the live Firebase project, so delete any test teams afterwards.

### Automated API tests

The tests run every registration and team-page case against local Firebase emulators, never the live project. They need Java 17 or newer. In one terminal run `npm run emulator` and wait for **All emulators ready**; in a second terminal run `npm run test:api`.

### Hackathon problem statements

Organisers create themes with a shared team capacity and problem statements at `/organiser/#ps`, publish and release them, and open selection. The leader of a confirmed Hackathon team chooses one problem statement on the team page. Data model, release/selection rules, reviewer walkthrough and isolated emulator tests (`node tools/run-problem-tests.mjs`) are in [docs/PROBLEM-STATEMENTS.md](docs/PROBLEM-STATEMENTS.md).

## Make changes

- Edit templates, styles, and behavior in `src/`. Schedule lives in `src/Schedule.html`, `src/Schedule.css`, and `src/Schedule.js`.
- Edit the registration screen in `registration/` and the team page in `dashboard/`. Validation shared by the browser and the API lives in `registration/rules.js`. The API lives in `api/` (`_team.js` describes the Firestore data).
- Edit the login page in `login/` (`index.html`, `login.js`, `login.css`). Google sign-in setup lives in `src/auth.js`; run `npm run build:auth` after changing it to regenerate `login/auth.js`, which the login, registration and team pages share.
- Run `node tools/build.mjs` to regenerate `index.html` and the scripts in `app/`.
- Refresh the preview and commit the source and generated files together. Serving the site needs no install or build; only the API (login, registration, team page) needs `npm install`.

Vercel serves the repository root as static files, plus the function in `api/`. See [DEPLOY.md](DEPLOY.md) for the preview and release workflow.
