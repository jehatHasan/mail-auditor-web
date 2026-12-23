import { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { Cloud, Loader2, LogIn, PackageCheck, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from './firebase';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function useAuth(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useAuth must be used inside FirebaseProvider');
  return ctx;
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error && err.message.includes('popup-closed')
          ? 'تم إغلاق نافذة تسجيل الدخول قبل الإكمال.'
          : 'تعذر تسجيل الدخول عبر جوجل. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8FAFC] dark:bg-[#0B111A] text-[#0F172A] dark:text-[#F1F5F9]">
        <Loader2 className="w-8 h-8 animate-spin text-[#0F3B66] dark:text-[#93C5FD]" />
        <p className="text-sm font-semibold text-[#475569] dark:text-[#94A3B8]">
          جاري الاتصال بخادم جوجل...
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F8FAFC] dark:bg-[#0B111A] text-[#0F172A] dark:text-[#F1F5F9]">
        <div className="w-full max-w-md rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-7 sm:p-8 space-y-6 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0F3B66] text-white flex items-center justify-center">
            <PackageCheck className="w-8 h-8" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold text-[#0F3B66] dark:text-[#93C5FD]">
              مدقق البريد
            </h1>
            <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
              فرز وتدقيق طرود ورواجع الشحن — حفظ سحابي نصّي فقط
            </p>
          </div>

          <div className="rounded-xl bg-[#E0F2FE]/60 dark:bg-sky-950/40 border border-[#7DD3FC] dark:border-sky-800 p-4 text-right space-y-2 text-xs text-[#075985] dark:text-sky-200">
            <div className="flex items-center gap-2 font-bold">
              <Cloud className="w-4 h-4 shrink-0" />
              <span>مزامنة وحفظ مجاني على خادم جوجل (Firestore)</span>
            </div>
            <div className="flex items-center gap-2 font-semibold opacity-90">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>بياناتك النصية خاصة ومحمية بحساب جوجل ولا تُحفظ أي صور</span>
            </div>
          </div>

          {authError && (
            <div className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] text-[#991B1B] px-3 py-2 text-xs font-semibold">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="w-full h-12 inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            <span>{signingIn ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول بحساب جوجل'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <FirebaseContext.Provider
      value={{ user, authReady, signingIn, signInWithGoogle, logout }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}
