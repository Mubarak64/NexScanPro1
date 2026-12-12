import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const firebaseProjectId =
  firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id'
    ? String(firebaseConfig.projectId)
    : '';

export const firestoreDatabaseId = firebaseConfig?.firestoreDatabaseId
  ? String(firebaseConfig.firestoreDatabaseId)
  : '(default)';

const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

export const adminAuth = adminApp ? getAuth(adminApp) : null;
