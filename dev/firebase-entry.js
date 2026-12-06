// The only Firebase APIs the portal uses. Bundled into /vendor/firebase.js so the CSP can keep script-src 'self'.
export { initializeApp } from 'firebase/app';
export {
  initializeAuth, browserLocalPersistence, connectAuthEmulator, onAuthStateChanged,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, signOut, reload,
} from 'firebase/auth';
export {
  getFirestore, connectFirestoreEmulator, doc, collection, collectionGroup, getDoc, getDocs,
  query, where, orderBy, limit, writeBatch, serverTimestamp, setDoc, Timestamp,
} from 'firebase/firestore/lite';
