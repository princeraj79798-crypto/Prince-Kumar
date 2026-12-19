import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { addDoc, collection, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isOfflineError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { BOOTSTRAPPED_ADMIN_EMAIL, PRINCIPAL_ADVISOR, stripUndefined } from '../lib/constants';
import { buildLoginAlertMessage, sendWhatsAppAutoAlert } from '../lib/whatsapp';
import type { UserProfile, UserRole } from '../types/insurance';

export interface LoginAlertEvent {
  displayName: string;
  contact: string;
  method: 'Phone OTP' | 'Google';
  message: string;
  autoSent?: boolean;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  role: UserRole;
  isAdmin: boolean;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  offlineWarning: boolean;
  otpSent: boolean;
  pendingPhone: string;
  lastLoginAlert: LoginAlertEvent | null;
  dismissLoginAlert: () => void;
  loginWithGoogle: () => Promise<void>;
  sendPhoneOtp: (phoneNumber: string, containerId: string) => Promise<boolean>;
  verifyPhoneOtp: (otp: string, fullName?: string) => Promise<boolean>;
  resetPhoneFlow: () => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

declare global {
  interface Window {
    __princeRecaptcha?: RecaptchaVerifier | null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [offlineWarning, setOfflineWarning] = useState(false);

  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [pendingPhone, setPendingPhone] = useState('');
  const [pendingName, setPendingName] = useState('');
  const [lastLoginAlert, setLastLoginAlert] = useState<LoginAlertEvent | null>(null);

  const recordLoginNotification = async (firebaseUser: User, displayName: string) => {
    const isPhoneUser = !firebaseUser.email && Boolean(firebaseUser.phoneNumber);
    const contact = firebaseUser.phoneNumber || firebaseUser.email || firebaseUser.uid;
    const method: 'Phone OTP' | 'Google' = isPhoneUser ? 'Phone OTP' : 'Google';
    const message = buildLoginAlertMessage({ displayName, contact, method });

    const alertKey = `pl_login_alert_${firebaseUser.uid}`;
    if (sessionStorage.getItem(alertKey)) return;
    sessionStorage.setItem(alertKey, '1');

    setLastLoginAlert({ displayName, contact, method, message, autoSent: false });

    try {
      await addDoc(collection(db, 'notifications'), {
        title: `User Login (${method})`,
        message: `${displayName} (${contact}) signed in via ${method}.`,
        type: 'customer',
        priority: 'medium',
        relatedEntityId: firebaseUser.uid,
        relatedEntityType: 'customer',
        isRead: false,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Do not block sign-in if notification write fails transiently
    }

    const sendRes = await sendWhatsAppAutoAlert(firebaseUser, {
      eventType: 'user_login',
      text: message,
    });
    if (sendRes.sent) {
      setLastLoginAlert((prev) => (prev ? { ...prev, autoSent: true } : prev));
    }
  };

  const syncUserProfile = async (
    firebaseUser: User,
    attempt = 0,
    preferredName?: string,
  ): Promise<void> => {
    const emailLower = (firebaseUser.email || '').toLowerCase();
    const isBootstrapped =
      firebaseUser.emailVerified && emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const phoneDigits = (firebaseUser.phoneNumber || '').replace(/\D/g, '');
    const safeEmail =
      firebaseUser.email ||
      (phoneDigits ? `${phoneDigits}@phone.princelife.in` : `${firebaseUser.uid}@users.princelife.in`);

    try {
      const adminRef = doc(db, 'admins', firebaseUser.uid);
      const adminSnap = await getDoc(adminRef);
      const hasAdminRecord = adminSnap.exists() || isBootstrapped;

      if (isBootstrapped && !adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: firebaseUser.uid,
          email: safeEmail,
          grantedBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
      }

      const userRef = doc(db, 'users', firebaseUser.uid);
      const userSnap = await getDoc(userRef);

      let resolvedName =
        preferredName ||
        (isBootstrapped
          ? PRINCIPAL_ADVISOR.fullName
          : firebaseUser.displayName || firebaseUser.phoneNumber || safeEmail.split('@')[0] || 'Customer');

      if (!userSnap.exists()) {
        const newProfile = stripUndefined({
          uid: firebaseUser.uid,
          displayName: resolvedName.slice(0, 120),
          email: safeEmail,
          phone: firebaseUser.phoneNumber || '',
          photoURL: firebaseUser.photoURL || '',
          role: isBootstrapped ? 'admin' : 'agent',
          designation: isBootstrapped ? PRINCIPAL_ADVISOR.designation : 'Customer / Member',
          branch: isBootstrapped ? PRINCIPAL_ADVISOR.branch : 'Patna, Bihar',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(userRef, newProfile);
        setProfile({
          id: firebaseUser.uid,
          uid: firebaseUser.uid,
          displayName: String(newProfile.displayName),
          email: String(newProfile.email),
          phone: String(newProfile.phone || ''),
          photoURL: String(newProfile.photoURL || ''),
          role: newProfile.role as UserRole,
          designation: String(newProfile.designation),
          branch: String(newProfile.branch),
        });
      } else {
        const data = userSnap.data() as Omit<UserProfile, 'id'>;
        resolvedName = data.displayName || resolvedName;
        setProfile({
          id: userSnap.id,
          ...data,
        });
      }

      setIsAdmin(hasAdminRecord);
      setOfflineWarning(false);

      if (!isBootstrapped) {
        void recordLoginNotification(firebaseUser, resolvedName);
      }
    } catch (err) {
      if (isOfflineError(err) && attempt < 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        return syncUserProfile(firebaseUser, attempt + 1, preferredName);
      }

      if (isOfflineError(err)) {
        setOfflineWarning(true);
      } else {
        console.error('Failed to sync user profile:', err);
      }

      setIsAdmin(isBootstrapped);
      setProfile({
        id: firebaseUser.uid,
        uid: firebaseUser.uid,
        displayName:
          preferredName ||
          firebaseUser.displayName ||
          firebaseUser.phoneNumber ||
          'Team Member',
        email: safeEmail,
        phone: firebaseUser.phoneNumber || '',
        photoURL: firebaseUser.photoURL || '',
        role: isBootstrapped ? 'admin' : 'agent',
      });
    }
  };

  useEffect(() => {
    void testConnection().then((ok) => {
      if (!ok) setOfflineWarning(true);
    });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        await syncUserProfile(firebaseUser, 0, pendingName || undefined);
      } else {
        setProfile(null);
        setIsAdmin(false);
        setOfflineWarning(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearRecaptcha = () => {
    if (window.__princeRecaptcha) {
      try {
        window.__princeRecaptcha.clear();
      } catch {
        // ignore stale verifier
      }
      window.__princeRecaptcha = null;
    }
  };

  const sendPhoneOtp = async (rawPhone: string, containerId: string): Promise<boolean> => {
    setAuthError(null);
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      setAuthError('Please enter a valid 10-digit mobile number.');
      return false;
    }
    const formatted = rawPhone.trim().startsWith('+')
      ? `+${digits}`
      : digits.length === 10
        ? `+91${digits}`
        : `+${digits}`;

    setAuthLoading(true);
    try {
      clearRecaptcha();
      const verifier = new RecaptchaVerifier(auth, containerId, {
        size: 'invisible',
      });
      window.__princeRecaptcha = verifier;
      const result = await signInWithPhoneNumber(auth, formatted, verifier);
      setConfirmationResult(result);
      setPendingPhone(formatted);
      setOtpSent(true);
      return true;
    } catch (error) {
      clearRecaptcha();
      const code = (error as { code?: string })?.code;
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Phone OTP login is not enabled yet in Firebase Console (Authentication → Sign-in method → Phone). Please enable it or use Google Sign-In.',
        );
      } else if (code === 'auth/invalid-phone-number') {
        setAuthError('Invalid phone number format. Example: 7979871606 or +919876543210.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Too many OTP requests. Please wait a few minutes and try again.');
      } else if (code === 'auth/captcha-check-failed') {
        setAuthError('Security check failed. Please refresh the page and try again.');
      } else {
        setAuthError('Could not send OTP right now. Verify Phone Auth is enabled in Firebase Console or sign in with Google.');
      }
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const verifyPhoneOtp = async (otp: string, fullName?: string): Promise<boolean> => {
    setAuthError(null);
    if (!confirmationResult) {
      setAuthError('Please request an OTP first.');
      return false;
    }
    const cleanOtp = otp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setAuthError('Please enter the 6-digit OTP sent to your mobile number.');
      return false;
    }

    setAuthLoading(true);
    try {
      if (fullName?.trim()) setPendingName(fullName.trim());
      const credential = await confirmationResult.confirm(cleanOtp);
      await syncUserProfile(credential.user, 0, fullName?.trim() || undefined);
      setOtpSent(false);
      setConfirmationResult(null);
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/invalid-verification-code') {
        setAuthError('Incorrect OTP code. Please double-check and try again.');
      } else if (code === 'auth/code-expired') {
        setAuthError('This OTP has expired. Please request a new OTP.');
      } else {
        setAuthError('OTP verification failed. Please try again.');
      }
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const resetPhoneFlow = () => {
    clearRecaptcha();
    setConfirmationResult(null);
    setOtpSent(false);
    setPendingPhone('');
    setAuthError(null);
  };

  const loginWithGoogle = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in was cancelled. Please try again when ready.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Pop-up was blocked by your browser. Please allow pop-ups and try again.');
      } else {
        setAuthError('Unable to sign in with Google. Please verify your connection and retry.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const logout = async () => {
    try {
      if (auth.currentUser) {
        sessionStorage.removeItem(`pl_login_alert_${auth.currentUser.uid}`);
      }
      await signOut(auth);
      setProfile(null);
      setIsAdmin(false);
      setOfflineWarning(false);
      setLastLoginAlert(null);
      resetPhoneFlow();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'auth/signOut');
    }
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      const ok = await testConnection();
      setOfflineWarning(!ok);
      await syncUserProfile(auth.currentUser);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role: isAdmin ? 'admin' : profile?.role || 'agent',
        isAdmin,
        authReady,
        authLoading,
        authError,
        offlineWarning,
        otpSent,
        pendingPhone,
        lastLoginAlert,
        dismissLoginAlert: () => setLastLoginAlert(null),
        loginWithGoogle,
        sendPhoneOtp,
        verifyPhoneOtp,
        resetPhoneFlow,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
