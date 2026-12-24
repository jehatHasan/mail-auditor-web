import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  flushDriveSave,
  initializeDriveStore,
  initializeNoLoginStore,
  reloadFromDrive,
  resetDriveStore,
} from '../data/drive/DriveStore';
import {
  googleDriveSignIn,
  initDriveAuth,
  logoutDrive,
  subscribeAuthExpired,
} from './firebase';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authNotice: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  syncNow: () => Promise<void>;
  reloadNow: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function useAuth(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useAuth must be used inside FirebaseProvider');
  return ctx;
}

/**
 * Opens the workspace immediately with ZERO login gate for all visitors.
 * Automatically persists locally and syncs to Google Drive in the background
 * when GOOGLE_APPS_SCRIPT_URL is configured (or when the owner optionally links Google).
 */
export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    void initializeNoLoginStore();

    const unsubAuth = initDriveAuth(
      (signedInUser) => {
        setUser(signedInUser);
      },
      () => {
        setUser(null);
      }
    );

    const unsubExpired = subscribeAuthExpired(() => {
      setAuthNotice('انتهت جلسة الربط المباشر بـ Google Drive، ويستمر الحفظ المحلي تلقائياً.');
    });

    return () => {
      unsubAuth();
      unsubExpired();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await googleDriveSignIn();
      setUser(result.user);
      await initializeDriveStore();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed')) {
        setAuthNotice('تم إغلاق نافذة تسجيل الدخول قبل الإكمال.');
      } else if (msg.includes('popup-blocked')) {
        setAuthNotice('المتصفح منع النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة والمحاولة مجدداً.');
      } else {
        setAuthNotice('تعذر ربط حساب Google Drive. يستمر الحفظ تلقائياً داخل المتصفح.');
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await logoutDrive();
    resetDriveStore();
    setUser(null);
    setAuthNotice(null);
    await initializeNoLoginStore();
  }, []);

  const syncNow = useCallback(async () => {
    await flushDriveSave();
  }, []);

  const reloadNow = useCallback(async () => {
    await reloadFromDrive();
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady: true,
        signingIn,
        authNotice,
        signInWithGoogle,
        logout,
        syncNow,
        reloadNow,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}
