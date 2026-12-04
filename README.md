# CamSuite

Gestion d'entretien de caméras de surveillance + pro forma / factures / bons de commande (PDF et Excel).

- Données synchronisées avec Supabase (table `cs_kv`, accès réservé au propriétaire via RLS).
- Connexion unique par appareil ; la session est ensuite conservée.
- Au premier login, les données déjà présentes dans le navigateur sont importées automatiquement.
  Si une version différente existe déjà dans le cloud, l'ancienne copie locale est gardée dans `localStorage` sous `cs_local_backup.<clé>`.

## Développement

    cp .env.example .env.local
    npm install
    npm run dev

Sans variables `VITE_SUPABASE_*`, l'application fonctionne en mode local uniquement.

## Déploiement

Chaque push sur `main` déploie sur GitHub Pages (Settings → Pages → Source : GitHub Actions).
