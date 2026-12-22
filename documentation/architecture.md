# Architecture - Gestionnaire de Notes (Online + Offline)

## Objectif
Quatre déclinaisons du même produit à partir d'une base commune :
- **Offline** (`apps/offline`) : PWA installable, IndexedDB + Service Worker, aucun réseau requis après installation. C'est la source fonctionnelle de la version web, Android et bureau.
- **Online** (`apps/online`) : Flask + base serveur, mono-utilisateur, accès réseau.
- **Android** (`apps/android`) : enveloppe Capacitor embarquant les fichiers générés depuis `apps/offline`.
- **Desktop** (`apps/desktop`) : enveloppe Electron embarquant les mêmes fichiers générés.

## Source unique de version
- `version.properties` (`versionName`, `versionCode`, `apkSha256`) est la seule source de version.
- `scripts/sync_web.py` génère et vérifie sans dérive :
  - `apps/offline/version.json` et `apps/offline/sw.js` (cache Service Worker versionné) ;
  - `docs/index.html` (depuis `docs/index.template.html`) et `docs/app/` (site PWA publié) ;
  - les assets embarqués `apps/android/android/app/src/main/assets/public/` et `apps/desktop/web/` ;
  - le champ `version` des `package.json`/`package-lock.json` Android et bureau.
- Ces fichiers générés (sauf sources de configuration) ainsi que les binaires APK/AAB/installateurs sont ignorés par Git. Les workflows CI/Pages/Release les reconstruisent.

## Contrat partagé
- Schéma : `shared/schema/data.schema.json` (`schemaVersion = 1`).
- Entités : `students`, `subjects`, `grades`, plus `classes` et `settings` pour la sauvegarde hors ligne.
- Endpoints online : `GET /api/export`, `POST /api/import`, CRUD `/api/students`, `/api/subjects`, `/api/grades`, `GET /api/stats`.
- L'import online et la restauration hors ligne valident le contrat avant toute écriture ; un import/une restauration invalide ne modifie rien.
- `coefficient` reste exposé dans le JSON online (2 pour /20, 1 pour /10) ; l'import accepte `scale` ou l'ancien `coefficient`.
- La sauvegarde/restauration JSON hors ligne (onglet Données) utilise le même format, avec validation complète.

## Application offline (`apps/offline`)
- `js/domain/` : logique pure testée (`birthdate.js`, `grades.js`, `school.js`, `setup.js`).
- `js/subjects.js`, `js/exporters.js` : règles des matières et génération XLSX.
- `js/bulletins.js`, `js/setup.js` : génération des bulletins PDF et assistant de configuration.
- `js/db.js` : IndexedDB v4, migrations, opérations multi-magasins atomiques (changement de classe, restauration).
- `js/store.js` : état applicatif et abonnements.
- `js/views.js` : rendu HTML sans accès direct au stockage.
- `js/backup.js` et `js/services/` : validation/sérialisation des sauvegardes, export Excel/PDF, application de l'assistant, plateforme.
- `js/app.js` : point d'entrée et événements.
- Tests : `tests/offline/*.test.js` avec `node --test`.

## Application online (`apps/online`)
- Factory `gdn/__init__.py` (`create_app`), configuration `gdn/config.py`, extensions `gdn/extensions.py`.
- Blueprints : `gdn/blueprints/web.py` (pages/formulaires) et `gdn/blueprints/api.py` (JSON).
- Services : `gdn/services/grades.py` (moyennes/statistiques/graphique), `exports.py` (Excel/PDF), `contract.py` (validation du schéma partagé).
- Modèles : `Student` (sans colonne `average`), `Subject` (barème /10 ou /20), `Grade`.
- Schéma géré uniquement par Alembic (`apps/online/migrations`) ; aucune création automatique de tables au démarrage.
- Sécurité : CSRF sur les formulaires, authentification HTTP Basic optionnelle, en-têtes CSP/X-Frame-Options/nosniff/Referrer-Policy/HSTS.
- Tests : `tests/online/test_online.py` (unittest).

## Qualité et automatisation
- `scripts/lint.py` : syntaxe Python/JS, JSON, contrôle de dérive, absence de binaires/secrets suivis, absence de `create_all`.
- `.github/workflows/ci.yml` : tests offline, tests online, lint.
- `.github/workflows/pages.yml` : génération et déploiement de `docs/` sur GitHub Pages.
- `.github/workflows/release.yml` : sur tag `v*`, vérifie la version, construit APK/AAB signés depuis les sources avec les secrets de signature et publie la Release GitHub.
- `.editorconfig` : conventions d'indentation/fins de ligne.

## Limites connues
- La version bureau Windows publiée reste historiquement 1.3.0 ; les sources actuelles (`apps/desktop`) suivent `version.properties` (1.5.4) et se reconstruisent localement.
- La publication GitHub Pages par workflow nécessite que la source Pages du dépôt soit réglée sur « GitHub Actions » ; la publication Play Store reste manuelle (identifiants Play Console hors dépôt).
