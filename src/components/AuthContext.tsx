import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider, sanitizeId, testConnection } from '../lib/firebase';
import { BOOTSTRAP_ADMIN_EMAIL } from '../lib/defaults';
import { ensureUserProfileAndWallet } from '../lib/store';
import {
  STAFF_ROLE_PERMISSIONS,
  type AdminMember,
  type CreditWallet,
  type StaffMember,
  type StaffRole,
  type UserProfile,
} from '../types/domain';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  wallet: CreditWallet | null;
  adminRecord: AdminMember | null;
  staffRecord: StaffMember | null;
  isAdmin: boolean;
  isStaff: boolean;
  roleLabel: string;
  permissions: string[];
  connectionStatus: 'checking' | 'online' | 'offline';
  signInGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (params: {
    name: string;
    email: string;
    password: string;
    phone?: string;
  }) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUserState: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<CreditWallet | null>(null);
  const [adminRecord, setAdminRecord] = useState<AdminMember | null>(null);
  const [staffRecord, setStaffRecord] = useState<StaffMember | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'checking' | 'online' | 'offline'>('checking');

  useEffect(() => {
    testConnection().then((res) => {
      setConnectionStatus(res.connected ? 'online' : 'offline');
    });
  }, []);

  const hydrateUser = useCallback(async (user: User | null) => {
    if (!user) {
      setUserProfile(null);
      setWallet(null);
      setAdminRecord(null);
      setStaffRecord(null);
      return;
    }

    try {
      const { profile, wallet: w } = await ensureUserProfileAndWallet({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Member',
        photoURL: user.photoURL || '',
      });
      setUserProfile(profile);
      setWallet(w);

      const safeUid = sanitizeId(user.uid);
      const [admSnap, stfSnap] = await Promise.all([
        getDoc(doc(db, 'admins', safeUid)).catch(() => null),
        getDoc(doc(db, 'staff', safeUid)).catch(() => null),
      ]);

      setAdminRecord(admSnap && admSnap.exists() ? (admSnap.data() as AdminMember) : null);
      setStaffRecord(stfSnap && stfSnap.exists() ? (stfSnap.data() as StaffMember) : null);
    } catch (err) {
      console.error('Failed to hydrate user profile:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await hydrateUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, [hydrateUser]);

  const refreshUserState = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      setFirebaseUser({ ...auth.currentUser } as User);
      await hydrateUser(auth.currentUser);
    }
  }, [hydrateUser]);

  const signInGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const loginWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const registerWithEmail = async (params: {
    name: string;
    email: string;
    password: string;
    phone?: string;
  }) => {
    const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
    await updateProfile(cred.user, { displayName: params.name.trim() });
    await sendEmailVerification(cred.user);
    await ensureUserProfileAndWallet({
      uid: cred.user.uid,
      email: params.email.trim(),
      displayName: params.name.trim(),
      phone: params.phone || '',
    });
    await hydrateUser(cred.user);
  };

  const sendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const requestPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const logout = async () => {
    await signOut(auth);
  };

  const isBootstrapOwner = Boolean(
    firebaseUser?.email &&
      firebaseUser.emailVerified &&
      firebaseUser.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
  );

  const isAdmin = Boolean(
    isBootstrapOwner ||
      (firebaseUser?.emailVerified && adminRecord && adminRecord.status === 'active')
  );

  const isStaff = Boolean(
    isAdmin || (firebaseUser?.emailVerified && staffRecord && staffRecord.status === 'active')
  );

  const roleLabel: string = isBootstrapOwner
    ? 'Super Admin'
    : adminRecord?.status === 'active'
    ? adminRecord.role
    : staffRecord?.status === 'active'
    ? staffRecord.role
    : 'Customer';

  const permissions: string[] = isBootstrapOwner
    ? STAFF_ROLE_PERMISSIONS['Super Admin']
    : adminRecord?.status === 'active'
    ? STAFF_ROLE_PERMISSIONS[(adminRecord.role as StaffRole) || 'Admin']
    : staffRecord?.status === 'active'
    ? staffRecord.permissions.length > 0
      ? staffRecord.permissions
      : STAFF_ROLE_PERMISSIONS[staffRecord.role] || []
    : [];

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        userProfile,
        wallet,
        adminRecord,
        staffRecord,
        isAdmin,
        isStaff,
        roleLabel,
        permissions,
        connectionStatus,
        signInGoogle,
        loginWithEmail,
        registerWithEmail,
        sendVerificationEmail,
        requestPasswordReset,
        logout,
        refreshUserState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
