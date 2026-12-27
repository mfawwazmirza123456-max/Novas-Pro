import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, LogOut, ShieldCheck } from 'lucide-react';
import type { CloudUserProfile, EngineMode } from '../lib/cloudStore';

interface AuthButtonProps {
  user: User | null;
  profile: CloudUserProfile | null;
  geminiConfigured: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onChangeEngine: (engine: EngineMode) => void;
  onOpenLibrary: () => void;
}

export function AuthButton({
  user,
  profile,
  geminiConfigured,
  onSignIn,
  onSignOut,
  onChangeEngine,
  onOpenLibrary,
}: AuthButtonProps) {
  const [open, setOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  if (!user) {
    return (
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          disabled={signingIn}
          onClick={async () => {
            setAuthError('');
            setSigningIn(true);
            try {
              await onSignIn();
            } catch (err) {
              const code = (err as { code?: string })?.code || '';
              if (code !== 'auth/popup-closed-by-user') {
                setAuthError('Sign-in could not complete. Please try again.');
              }
            } finally {
              setSigningIn(false);
            }
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-.9 2.3-2 3v2.5h3.2c1.9-1.7 3.1-4.3 3.1-7.3z"
            />
            <path
              fill="currentColor"
              d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.2-2.5c-.9.6-2.1 1-3.6 1-2.7 0-5.1-1.9-5.9-4.4H2.8v2.6C4.5 19.6 8 22 12 22z"
            />
            <path
              fill="currentColor"
              d="M6.1 13.6c-.2-.6-.3-1.1-.3-1.6s.1-1 .3-1.6V7.8H2.8C2.1 9.1 1.7 10.5 1.7 12s.4 2.9 1.1 4.2l3.3-2.6z"
            />
            <path
              fill="currentColor"
              d="M12 6c1.5 0 2.9.5 3.9 1.5l2.9-2.9C17.1 3 14.8 2 12 2 8 2 4.5 4.4 2.8 7.8l3.3 2.6C6.9 7.9 9.3 6 12 6z"
            />
          </svg>
          <span>{signingIn ? 'Opening...' : 'Sign in'}</span>
        </button>
        {authError && (
          <div className="absolute right-0 mt-2 w-64 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/80 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 shadow-lg z-50">
            {authError}
          </div>
        )}
      </div>
    );
  }

  const avatar = user.photoURL || profile?.photoURL;
  const initial = (user.displayName || user.email || 'U').charAt(0).toUpperCase();
  const activeEngine = profile?.defaultEngine || 'gemini';

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Open Google account menu"
        className="h-9 w-9 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-blue-600 text-white text-sm font-semibold flex items-center justify-center hover:ring-2 hover:ring-blue-500/40 transition-all shrink-0"
      >
        {avatar ? (
          <img
            src={avatar}
            alt={user.displayName || 'Account avatar'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          initial
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-white dark:bg-[#1A1F2B] border border-slate-200 dark:border-slate-700 shadow-2xl p-4 z-50 space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-full overflow-hidden bg-blue-600 text-white font-semibold flex items-center justify-center shrink-0">
              {avatar ? (
                <img
                  src={avatar}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                initial
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.displayName || profile?.displayName || 'Account'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-[#11151D] p-3 text-xs space-y-1.5">
            <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {geminiConfigured
                  ? 'Gemini API connected on server'
                  : 'Server key not set in Settings > Secrets'}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
              Your search mode, bookmarks, and saved searches sync securely to your account. API
              keys stay safely on the server.
            </p>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Default search mode
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#11151D]">
              {(['gemini', 'web'] as EngineMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeEngine(mode)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    activeEngine === mode
                      ? 'bg-white dark:bg-[#1A1F2B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {activeEngine === mode && <Check className="w-3 h-3 text-blue-600" />}
                  {mode === 'gemini' ? 'Gemini AI' : 'Live Web'}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenLibrary();
              }}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              Open saved library
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void onSignOut();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
