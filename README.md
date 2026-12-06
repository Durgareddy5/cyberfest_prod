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

## Try registration locally

For a full registration test, also install Java 21 or newer and confirm that `java -version` works in your terminal. Use the same cloned folder and run:

```sh
npm install
npm run emulator
```

The first run downloads the local Firestore emulator and needs internet access. No Firebase login, credentials, or live project setup are needed. Keep this terminal open. Once it says **All emulators ready**, open a second terminal in the same folder:

```sh
npm run seed
npm run dev:registration
```

Open [the full local preview](http://localhost:4194/) or go directly to [registration](http://localhost:4194/registration/). Use made-up participant details and an unused 12-digit transaction reference (UTR ID) such as `012345678901`. The test QR cannot take payments. Review test registrations in the [Firestore emulator](http://127.0.0.1:4407/firestore). Emulator data is temporary. Run the seed command again after restarting it. Local registration always uses the emulator, never the live database.

On Windows, if PowerShell blocks the npm scripts, use `npm.cmd` and `npx.cmd` in the commands above. If registration reports a connection error, check that the emulator is still running and that you opened port **4194**.

### How registration runs in production

The registration API is a Vercel Function in [api/registration.js](api/registration.js), served at `/api/registration` next to the site. It writes to Firestore (free Spark plan) with a service account key stored in the Vercel environment variable `FIREBASE_SERVICE_ACCOUNT`. Browsers cannot read or write Firestore directly: [firestore.rules](firestore.rules) denies all client access. See [DEPLOY.md](DEPLOY.md) for the one-time setup, done entirely in the Firebase and Vercel websites.

- In Firestore, `publicConfig/payment` holds `enabled` (Boolean), `payeeName` (String) and `qrImageUrl` (String). Set `enabled` to `false` to close registration without a redeploy.
- The server saves one reference per team payment and leaves it pending verification. Organisers must reconcile the reference and amount against the receiving payment account before confirming the team. Restrict access to those records to designated organisers.

## Make changes

- Edit templates, styles, and behavior in `src/`. Schedule lives in `src/Schedule.html`, `src/Schedule.css`, and `src/Schedule.js`.
- Edit the registration screen in `registration/`. Validation shared by the browser and the API lives in `registration/rules.js`.
- Edit the login page in `login/` (`index.html`, `login.js`, `login.css`). Google sign-in setup lives in `src/auth.js`; run `npm run build:auth` after changing it to regenerate `login/auth.js`.
- To try login locally against the live Firebase project, create `.env` (or `.env.local`) in the project folder (never committed) with `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` copied from the service account key (keep the private key in double quotes), plus `ADMIN_EMAILS=you@gmail.com`. Then run `npm install` and `npm start` and open http://localhost:5174/login/.
- Run `node tools/build.mjs` to regenerate `index.html` and the scripts in `app/`.
- Refresh the preview and commit the source and generated files together. Serving the site needs no install or build; only local registration tests need `npm install`.

Vercel serves the repository root as static files, plus the function in `api/`. See [DEPLOY.md](DEPLOY.md) for the preview and release workflow.
