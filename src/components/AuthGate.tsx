import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Camera, Loader2, Lock } from 'lucide-react';
import {
  cancelHydration,
  hasLocalData,
  hydrate,
  isOwner,
  markOffline,
  withTimeout,
} from '../lib/cloud';
import { cloudEnabled, supabase } from '../lib/supabase';

type Phase = 'loading' | 'login' | 'ready';

export function AuthGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(cloudEnabled ? 'loading' : 'ready');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function enter(): Promise<void> {
    if (!supabase) return;
    const owner = await withTimeout(isOwner(), 8000);
    if (owner === false) {
      await supabase.auth.signOut();
      setError("Ce compte n'est pas autorisé à utiliser CamSuite.");
      setPhase('login');
      return;
    }
    try {
      const done = await withTimeout(hydrate(), 10000);
      if (done === 'timeout' || owner === 'timeout' || owner === 'unknown') {
        cancelHydration();
        markOffline();
      }
    } catch {
      // Réseau indisponible : on continue avec les données locales, la synchro reprendra seule.
      cancelHydration();
      markOffline();
    }
    setPhase('ready');
  }

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    withTimeout(supabase.auth.getSession(), 6000).then((res) => {
      if (cancelled) return;
      const failed = res === 'timeout' || Boolean(res.error);
      if (res !== 'timeout' && !res.error && res.data.session) void enter();
      else if (failed && hasLocalData()) {
        // Pas de réseau pour renouveler la session : on ouvre quand même avec les données locales.
        cancelHydration();
        markOffline();
        setPhase('ready');
      } else setPhase('login');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (err) {
      setError('Email ou mot de passe incorrect.');
      setBusy(false);
      return;
    }
    setPhase('loading');
    await enter();
    setBusy(false);
  }

  if (phase === 'ready') return <>{children}</>;

  if (phase === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Chargement de vos données…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="mb-5 flex items-center gap-2 text-xl font-extrabold text-[#1e3c72]">
          <Camera className="h-6 w-6" />
          CamSuite
        </div>
        <p className="mb-4 text-sm text-slate-600">
          Connexion unique : votre session est ensuite conservée sur cet appareil.
        </p>
        <label className="mb-3 block text-sm font-semibold text-slate-700">
          Email
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-normal"
          />
        </label>
        <label className="mb-4 block text-sm font-semibold text-slate-700">
          Mot de passe
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-normal"
          />
        </label>
        {error && <p className="mb-3 text-sm font-medium text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1e3c72] px-4 py-2.5 font-semibold text-white disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
          Se connecter
        </button>
      </form>
    </div>
  );
}
