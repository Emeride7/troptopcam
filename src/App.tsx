import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Palette } from 'lucide-react';
import { CloudStatus } from './components/CloudStatus';
import { ConfirmModal, type ConfirmOptions } from './components/ConfirmModal';
import { ToastContainer } from './components/Toast';
import { EntretienPage } from './pages/EntretienPage';
import { FacturePage } from './pages/FacturePage';
import { HomePage } from './pages/HomePage';
import { InstallationPage } from './pages/InstallationPage';
import type { AppRoute, ToastMessage, ToastType } from './types';
import { hexToRgb, lightenDarkenColor, uid } from './utils/shared';

function parseRouteFromHash(): AppRoute {
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === '/entretien' || hash === 'entretien') return 'entretien';
  if (hash === '/installation' || hash === 'installation') return 'installation';
  if (hash === '/facture' || hash === 'facture') return 'facture';
  return 'home';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseRouteFromHash());
  const [themeColor, setThemeColor] = useState<string>(() => {
    return localStorage.getItem('themePrimary') || '#1e3c72';
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    options: ConfirmOptions | null;
  }>({ open: false, options: null });

  const confirmResolverRef = useRef<((value: boolean) => void) | null>(null);

  // Application du thème CSS et persistance
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--primary', themeColor);
    root.style.setProperty('--secondary', lightenDarkenColor(themeColor, 28));
    const [r, g, b] = hexToRgb(themeColor);
    root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.09)`);
    localStorage.setItem('themePrimary', themeColor);
  }, [themeColor]);

  // Synchronisation avec le hash navigateur
  useEffect(() => {
    const onHashChange = () => setRoute(parseRouteFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    const targetHash = nextRoute === 'home' ? '#/' : `#/${nextRoute}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const showToast = useCallback((text: string, type: ToastType = 'info') => {
    const id = uid();
    setToasts((prev) => [...prev.slice(-2), { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const requestConfirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmState({ open: true, options });
    });
  }, []);

  const handleConfirmChoice = useCallback((accepted: boolean) => {
    setConfirmState({ open: false, options: null });
    confirmResolverRef.current?.(accepted);
    confirmResolverRef.current = null;
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Barre de navigation unifiée (contrat 3 zones) */}
      <header className="no-print border-b border-slate-200 bg-[var(--primary)] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-3 py-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <Camera className="h-5 w-5" />
            <span>CamSuite</span>
          </button>

          <nav
            className="order-3 grid w-full grid-cols-4 gap-1.5 border-t border-white/15 pt-2.5 md:order-2 md:flex md:w-auto md:items-center md:gap-5 md:border-t-0 md:pt-0"
            aria-label="Navigation principale"
          >
            <button
              type="button"
              onClick={() => navigate('home')}
              className={`flex min-h-[40px] items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-3 sm:text-sm ${
                route === 'home'
                  ? 'bg-white/20 text-white'
                  : 'text-white/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              Accueil
            </button>
            <button
              type="button"
              onClick={() => navigate('entretien')}
              className={`flex min-h-[40px] items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-3 sm:text-sm ${
                route === 'entretien'
                  ? 'bg-white/20 text-white'
                  : 'text-white/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              Entretien
            </button>
            <button
              type="button"
              onClick={() => navigate('installation')}
              className={`flex min-h-[40px] items-center justify-center rounded-lg px-1 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-3 sm:text-sm ${
                route === 'installation'
                  ? 'bg-white/20 text-white'
                  : 'text-white/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              Installation
            </button>
            <button
              type="button"
              onClick={() => navigate('facture')}
              className={`flex min-h-[40px] items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-3 sm:text-sm ${
                route === 'facture'
                  ? 'bg-white/20 text-white'
                  : 'text-white/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="sm:hidden">Facturation</span>
              <span className="hidden sm:inline">Pro forma / Facture / BC</span>
            </button>
          </nav>

          <label
            htmlFor="themeColor"
            className="order-2 flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-white/20 md:order-3"
            title="Personnaliser la couleur principale (interface et PDF)"
          >
            <Palette className="h-4 w-4" />
            <span className="hidden sm:inline">Thème</span>
            <input
              id="themeColor"
              type="color"
              value={themeColor}
              onChange={(e) => setThemeColor(e.target.value)}
              className="h-5 w-5 cursor-pointer rounded-full border border-white bg-transparent p-0"
            />
          </label>
        </div>
      </header>

      {/* Contenu principal */}
      <main className="flex-1">
        {route === 'home' && <HomePage onNavigate={navigate} />}
        {route === 'entretien' && (
          <EntretienPage
            themeColor={themeColor}
            showToast={showToast}
            requestConfirm={requestConfirm}
            onNavigate={navigate}
          />
        )}
        {route === 'installation' && (
          <InstallationPage
            themeColor={themeColor}
            showToast={showToast}
            requestConfirm={requestConfirm}
            onNavigate={navigate}
          />
        )}
        {route === 'facture' && (
          <FacturePage
            themeColor={themeColor}
            showToast={showToast}
            requestConfirm={requestConfirm}
          />
        )}
      </main>

      {/* Pied de page unifié */}
      <footer className="no-print border-t border-slate-200 bg-white px-4 py-4 text-center text-xs text-slate-500">
        CamSuite · Gestion d'entretien &amp; Facturation · Sauvegarde automatique
        <CloudStatus />
      </footer>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      <ConfirmModal
        open={confirmState.open}
        options={confirmState.options}
        onConfirm={() => handleConfirmChoice(true)}
        onCancel={() => handleConfirmChoice(false)}
      />
    </div>
  );
}
