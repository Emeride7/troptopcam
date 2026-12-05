// Service worker CamSuite : l'application démarre même sans réseau.
// Les données (Supabase) ne sont jamais mises en cache ici : elles restent dans le navigateur
// (localStorage) et se resynchronisent automatiquement au retour du réseau.
const CACHE = 'camsuite-shell-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // Page : réseau d'abord (toujours la dernière version), cache en secours hors ligne
  if (req.mode === 'navigate') {
    const fromCache = () => caches.match(self.registration.scope);
    const network = fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(self.registration.scope, copy));
      return res;
    });
    // Réseau mobile lent : au-delà de 4 s on ouvre la version en cache.
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
    event.respondWith(
      Promise.race([network, timeout])
        .then((res) => res || fromCache().then((c) => c || network))
        .catch(() => fromCache())
    );
    return;
  }

  // Fichiers de l'app (noms à empreinte) : cache d'abord
  event.respondWith(
    caches.match(req).then((hit) =>
      hit ||
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
    )
  );
});
