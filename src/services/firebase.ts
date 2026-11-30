import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App
export const app = initializeApp(firebaseConfig);

// Initialize Firestore (using firestoreDatabaseId when configured, otherwise default database)
const firestoreDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);

// Export Authentication instance
export const auth = getAuth(app);

// Google Workspace Drive OAuth Provider (client-side in-memory token only; NEVER persisted to storage)
export const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
];

export const DESIGNATED_DRIVE_EMAIL = 'tac.cmsdoc@gmail.com';

const driveProvider = new GoogleAuthProvider();
DRIVE_SCOPES.forEach((scope) => driveProvider.addScope(scope));
driveProvider.setCustomParameters({
  prompt: 'select_account consent',
  login_hint: DESIGNATED_DRIVE_EMAIL,
});

let cachedDriveAccessToken: string | null = null;
let cachedDriveEmail: string | null = null;

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function getDriveConnectedEmail(): string | null {
  return cachedDriveEmail;
}

export function clearDriveSession(): void {
  cachedDriveAccessToken = null;
  cachedDriveEmail = null;
}

export function initDriveAuth(
  onSignedIn?: (email: string | null, accessToken: string | null) => void,
  onSignedOut?: () => void
): () => void {
  return onAuthStateChanged(auth, (firebaseUser) => {
    if (!firebaseUser) {
      clearDriveSession();
      onSignedOut?.();
    } else {
      const email = (firebaseUser.email || '').trim().toLowerCase();
      if (email && email !== DESIGNATED_DRIVE_EMAIL.toLowerCase()) {
        clearDriveSession();
        signOut(auth).catch(() => {});
        onSignedOut?.();
        return;
      }
      cachedDriveEmail = firebaseUser.email || cachedDriveEmail;
      onSignedIn?.(cachedDriveEmail, cachedDriveAccessToken);
    }
  });
}

export async function googleSignInForDrive(
  expectedEmail: string = DESIGNATED_DRIVE_EMAIL
): Promise<{
  email: string | null;
  accessToken: string;
}> {
  const targetEmail = (expectedEmail || DESIGNATED_DRIVE_EMAIL).trim().toLowerCase();
  const result = await signInWithPopup(auth, driveProvider);
  const signedInEmail = (result.user?.email || '').trim();
  if (!signedInEmail || signedInEmail.toLowerCase() !== targetEmail) {
    clearDriveSession();
    try {
      await signOut(auth);
    } catch {
      // ignore signOut failure
    }
    throw new Error(
      `Wrong Google Drive account selected (${signedInEmail || 'unknown'}). Backups are strictly restricted to ${expectedEmail || DESIGNATED_DRIVE_EMAIL}. Please click Sign in again and choose "Use another account" to select ${expectedEmail || DESIGNATED_DRIVE_EMAIL}.`
    );
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google OAuth sign-in did not return a Drive access token. Please allow Drive permissions and try again.');
  }
  cachedDriveAccessToken = accessToken;
  cachedDriveEmail = signedInEmail;
  return { email: cachedDriveEmail, accessToken };
}

export async function signOutGoogleDrive(): Promise<void> {
  clearDriveSession();
  try {
    await signOut(auth);
  } catch {
    // ignore signOut errors if already signed out
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// CRITICAL CONSTRAINT: Test connectivity on application boot
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log('[Firebase] Successfully validated Firestore cloud connection.');
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    } else {
      console.warn('[Firebase] Notice during testConnection:', error);
    }
    return false;
  }
}

// Invoke connection validation
testConnection();
