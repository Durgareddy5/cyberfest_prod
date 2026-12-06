import { initializeApp, initializeAuth, browserLocalPersistence, connectAuthEmulator, getFirestore, connectFirestoreEmulator } from '/vendor/firebase.js';
import { local, production, emulators } from './config.js';

export const isLocal = ['127.0.0.1', 'localhost'].includes(location.hostname);
const config = isLocal ? local : production;

export const configured = Boolean(config);
export let auth = null;
export let db = null;

if (config) {
  const app = initializeApp(config);
  auth = initializeAuth(app, { persistence: browserLocalPersistence });
  db = getFirestore(app);
  if (isLocal) {
    connectAuthEmulator(auth, emulators.auth, { disableWarnings: true });
    connectFirestoreEmulator(db, emulators.firestoreHost, emulators.firestorePort);
  }
}
