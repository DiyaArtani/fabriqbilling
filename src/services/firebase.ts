import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const firebaseEnv = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

const REQUIRED_ENV_MAP: Array<[keyof typeof firebaseEnv, string]> = [
  ['apiKey', 'VITE_FIREBASE_API_KEY'],
  ['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'VITE_FIREBASE_PROJECT_ID'],
  ['storageBucket', 'VITE_FIREBASE_STORAGE_BUCKET'],
  ['messagingSenderId', 'VITE_FIREBASE_MESSAGING_SENDER_ID'],
  ['appId', 'VITE_FIREBASE_APP_ID'],
];

function isPlaceholder(value: string): boolean {
  return !value || value.startsWith('YOUR_') || value.startsWith('MY_');
}

export const missingFirebaseEnvKeys = REQUIRED_ENV_MAP.filter(([field]) =>
  isPlaceholder(firebaseEnv[field])
).map(([, envName]) => envName);

export const isFirebaseConfigured = missingFirebaseEnvKeys.length === 0;

const ADMIN_EMAILS = new Set(
  (import.meta.env.VITE_ADMIN_EMAILS || '')
    .split(',')
    .map((e: string) => e.trim().toLowerCase())
    .filter(Boolean)
);

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.has(email.trim().toLowerCase());
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let firestoreDb: Firestore | null = null;

if (isFirebaseConfigured) {
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseEnv);
  firebaseAuth = getAuth(firebaseApp);
  setPersistence(firebaseAuth, browserLocalPersistence).catch(() => {
    // Persistence falls back to default if browser storage is restricted
  });
  firestoreDb = getFirestore(firebaseApp);
}

export const auth = firebaseAuth;
export const db = firestoreDb;
export const googleProvider = new GoogleAuthProvider();

export function requireAuth(): Auth {
  if (!firebaseAuth) {
    throw new Error(
      `Firebase is not configured. Missing env variables: ${missingFirebaseEnvKeys.join(', ')}`
    );
  }
  return firebaseAuth;
}

export function requireDb(): Firestore {
  if (!firestoreDb) {
    throw new Error(
      `Cloud Firestore is not configured. Missing env variables: ${missingFirebaseEnvKeys.join(', ')}`
    );
  }
  return firestoreDb;
}
