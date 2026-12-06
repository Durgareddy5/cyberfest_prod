// Firebase web app config. These values are public identifiers, not secrets: access is enforced by
// firestore.rules. Never put service-account keys or admin credentials in this folder.

// Local development: Auth + Firestore emulators with a demo project (no real Firebase project is touched).
export const local = {
  apiKey: 'demo-api-key',
  authDomain: 'demo-cyberfest-2027.firebaseapp.com',
  projectId: 'demo-cyberfest-2027',
};

// Production: fill in from Firebase console → Project settings → Your apps → Web app, before launch.
// While this is null the portal pages show "Sign-in isn't available yet" instead of failing.
export const production = null;
// export const production = { apiKey: '…', authDomain: '…', projectId: '…', appId: '…' };

export const emulators = { auth: 'http://127.0.0.1:9099', firestoreHost: '127.0.0.1', firestorePort: 8180 };
