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

## Contrat partagé (socle `students` / `subjects` / `grades`)
- Schéma : `shared/schema/data.schema.json` (`schemaVersion = 1`).
- **Option A retenue** : `apps/online` est une application **legacy, gelée fonctionnellement**. Elle ne reçoit plus de nouvelles fonctionnalités (le durcissement sécurité du Lot 2 est livré : authentification par défaut, bind local, secret obligatoire, CSP stricte, CSRF API). La progression fonctionnelle se fait dans `apps/offline`, source de vérité.
- Le contrat partagé se limite au socle `students`, `subjects`, `grades` (`id`, `name`, barème `scale`, `value`…). Les champs `classes` et `settings`, ainsi que les métadonnées riches de l'élève et des matières, sont une **extension propre à la sauvegarde hors ligne**.
- Endpoints online : `GET /api/export`, `POST /api/import`, CRUD `/api/students`, `/api/subjects`, `/api/grades`, `GET /api/stats`.
- L'import online et la restauration hors ligne valident le contrat avant toute écriture ; un import/une restauration invalide ne modifie rien.
- **Import offline → online (perte documentée)** : seuls l'identifiant et le nom des élèves, l'identifiant, le nom et le barème des matières, et la valeur des notes sont conservés. Sont ignorés : classes (`class_id`, `classes`), années scolaires (`school_year`, `activeSchoolYear`, `schoolYears`), métadonnées élèves (`sex`, `birthdate`, `notes`, `created_at`), réglages matières (`coefficient` recalculé du barème, `counts`, `rounding`, `created_at`) et `class_subjects`. Un aller-retour offline → online → offline n'est donc pas fidèle.
- `coefficient` reste exposé dans le JSON online (2 pour /20, 1 pour /10) ; l'import accepte `scale` ou l'ancien `coefficient`.
- La sauvegarde/restauration JSON hors ligne (onglet Données) utilise le même format étendu, avec validation complète.

## Application offline (`apps/offline`)
- `js/domain/` : logique pure testée (`birthdate.js`, `grades.js`, `school.js`, `setup.js`, `validation.js`).
- `js/subjects.js`, `js/exporters.js` : règles des matières et génération XLSX.
- `js/bulletins.js`, `js/setup.js` : génération des bulletins PDF et assistant de configuration.
- `js/db.js` : IndexedDB v4, migrations, opérations multi-magasins atomiques (changement de classe, assistant, restauration) ; les invariants métier y sont appliqués via `domain/validation.js` avant toute écriture ; `getAllData` lit tous les magasins dans une transaction unique.
- `js/store.js`, `js/sync.js` : état applicatif, rechargement sérialisé et synchronisation inter-onglets (BroadcastChannel, repli `storage`).
- `js/views.js` : rendu HTML sans accès direct au stockage.
- `js/backup.js` et `js/services/` : validation/sérialisation des sauvegardes, export Excel/PDF, application atomique de l'assistant, plateforme.
- `js/app.js` : point d'entrée, événements protégés et écran de reprise si IndexedDB ne peut pas s'ouvrir.
- Tests : `tests/offline/*.test.js` avec `node --test` (dont intégration IndexedDB simulée par `tests/offline/helpers/fake-indexeddb.js`) et `tests/e2e/offline.spec.js` avec Playwright/Chromium (vrai navigateur, vrai IndexedDB) pour l'assistant, le changement de classe, la reprise du stockage et la synchronisation multi-onglets.

## Application online (`apps/online`, legacy gelée)
> **Statut : legacy / gelée fonctionnellement (Option A).** Aucune nouvelle fonctionnalité métier n'est ajoutée ici : la source de vérité fonctionnelle est `apps/offline`. Le **Lot 2** de durcissement sécurité est livré : authentification HTTP Basic obligatoire par défaut (échec fermé), écoute locale `127.0.0.1` par défaut, `SECRET_KEY` obligatoire (≥ 32 caractères, valeurs factices refusées), CSP stricte sans `unsafe-inline`, CSRF sur les formulaires et l'API JSON. Le **Lot 4** d'observabilité et d'exploitation est livré : journaux JSON corrélés par `X-Request-ID`, limitation des tentatives d'authentification échouées (`429` + `Retry-After`), sauvegardes SQLite cohérentes avant import et via `flask --app app backup-db` avec rotation. Le contrat partagé est limité au socle `students` / `subjects` / `grades` ; importer une sauvegarde offline vers online ignore classes, années, métadonnées et réglages (voir `apps/online/README.md` et `documentation/architecture.md`).
- Factory `gdn/__init__.py` (`create_app`), configuration `gdn/config.py`, extensions `gdn/extensions.py`.
- Blueprints : `gdn/blueprints/web.py` (pages/formulaires) et `gdn/blueprints/api.py` (JSON).
- Services : `gdn/services/grades.py` (moyennes/statistiques/graphique), `exports.py` (Excel/PDF), `contract.py` (validation du schéma partagé).
- Modèles : `Student` (sans colonne `average`), `Subject` (barème /10 ou /20), `Grade`.
- Schéma géré uniquement par Alembic (`apps/online/migrations`) ; aucune création automatique de tables au démarrage.
- Sécurité : authentification HTTP Basic obligatoire par défaut (échec fermé 503/401), `SECRET_KEY` obligatoire et robuste, écoute locale `127.0.0.1` par défaut, CSRF sur les formulaires et l'API JSON, CSP stricte sans `unsafe-inline` ni gestionnaire inline, en-têtes `X-Frame-Options`/`nosniff`/`Referrer-Policy`/`Permissions-Policy`/COOP/CORP/HSTS.
- Observabilité/exploitation : `observability.py` (journaux JSON structurés, `X-Request-ID`, aucun secret journalisé), `rate_limit.py` (fenêtre glissante des échecs Basic par IP et par processus, `429` + `Retry-After`), `backups.py` (sauvegarde SQLite via API backup + `PRAGMA quick_check`, empreinte SHA-256, rotation `BACKUP_KEEP`, sauvegarde `pre-import`, commande CLI `backup-db`). Les migrations ne désactivent plus le logger applicatif (`disable_existing_loggers=False`).
- Tests : `tests/online/test_online.py` et `tests/online/test_operations.py` (unittest).

## Qualité et automatisation
- `scripts/lint.py` : syntaxe Python/JS, JSON, contrôle de dérive, absence de binaires/secrets suivis, absence de `create_all`, garde-fous sécurité online (CSP stricte, aucun script/handler inline, écoute locale par défaut).
- `.github/workflows/ci.yml` : tests offline, tests E2E Playwright (Chromium), tests online, lint.
- `.github/workflows/pages.yml` : génération et déploiement de `docs/` sur GitHub Pages.
- `.github/workflows/release.yml` : sur tag `v*`, vérifie d'abord la cohérence de version et exécute les mêmes contrôles qualité que la CI (tests offline, tests E2E Playwright, tests online, lint, vérification des empreintes/`versionCode`), puis construit l'APK/AAB signé depuis les sources et publie la Release GitHub.
- `.editorconfig` : conventions d'indentation/fins de ligne.

## Limites connues
- La version bureau Windows publiée reste historiquement 1.3.0 ; les sources actuelles (`apps/desktop`) suivent `version.properties` (1.5.4) et se reconstruisent localement.
- La publication GitHub Pages par workflow nécessite que la source Pages du dépôt soit réglée sur « GitHub Actions » ; la publication Play Store reste manuelle (identifiants Play Console hors dépôt).
- Online : l'authentification HTTP Basic doit impérativement être servie derrière HTTPS (reverse proxy) ; `GDN_ALLOW_ANONYMOUS=true` est réservé au développement local sur boucle locale.
- Online : la limitation des tentatives est stockée en mémoire par processus ; en multi-workers ou multi-instances, compléter par une limitation au niveau du reverse proxy. Les sauvegardes automatiques/cli ne concernent que SQLite et la restauration est manuelle (application arrêtée).
