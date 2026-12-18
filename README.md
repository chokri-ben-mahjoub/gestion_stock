# Gestion de stock

Application de bureau 100 % locale (Electron + React + SQLite via better-sqlite3), même architecture que `../quincaillerie`.

## Installation

```powershell
npm install --ignore-scripts
node node_modules/electron/install.js
cd node_modules/better-sqlite3; npx prebuild-install --runtime=electron --target=33.4.11 --arch=x64; cd ../..
```

(`--ignore-scripts` évite la compilation native de better-sqlite3 : on récupère le binaire précompilé pour Electron.)

## Commandes

- `npm run dev` : lance l'application en développement
- `npm run build` puis `npm start` : build + lancement
- `npm run typecheck` : vérification TypeScript
- `npm run dist` : installateur Windows (dossier `dist/`)

## Données

Base SQLite : `%APPDATA%\gestion-stock\gestion-stock.db` (créée au premier lancement, migrations via `PRAGMA user_version`).
Le stock d'un article est dérivé du journal `movements` (trigger SQL) : on ne le modifie jamais directement.

## Fonctions

Tableau de bord (valeur du stock, ruptures, stock bas), articles (CRUD, recherche, filtres), mouvements
(entrée, sortie, inventaire, ajustement), catégories, fournisseurs, export CSV (Excel FR).
