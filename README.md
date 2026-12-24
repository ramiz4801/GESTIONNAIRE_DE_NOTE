# Gestionnaire de Notes - Online + Offline

Ce dépôt contient deux approches du même projet, avec un contrat de données partagé :

- `apps/offline/` : version PWA installable, utilisable hors ligne (**source de vérité fonctionnelle** pour web, Android et bureau)
- `apps/online/` : version web Flask (réseau, mono-utilisateur), **legacy / gelée fonctionnellement (Option A)** — durcissement sécurité Lot 2 livré (authentification par défaut, bind local, secret obligatoire, CSP stricte, CSRF API) et exploitation Lot 4 livrée (journaux JSON corrélés, limitation des tentatives, sauvegardes SQLite)
- `apps/android/` : projet Capacitor/Android qui embarque la PWA (sources et wrapper Gradle)
- `apps/desktop/` : projet Electron Windows qui embarque la PWA
- `shared/schema/data.schema.json` : contrat JSON partagé (socle `students` / `subjects` / `grades`) pour l’export/import et la sauvegarde/restauration ; `classes` et `settings` sont une extension hors ligne, ignorée par l’import online (pertes documentées dans `apps/online/README.md`)
- `documentation/` : documentation technique et guides de publication
- `docs/` : site public généré (GitHub Pages) — ne pas modifier `docs/index.html` ni `docs/app/` à la main
- `version.properties` : **source unique de version** (`versionName`, `versionCode`, `apkSha256`)

## Version et fichiers générés

`version.properties` pilote la version de l’application, le cache du Service Worker, le site public et les paquets Android/bureau.

```bash
python3 scripts/sync_web.py          # régénère toutes les copies dérivées
python3 scripts/sync_web.py --check  # vérifie qu’il n’y a aucune dérive
```

Sont générés (et ignorés par Git) : `apps/offline/version.json`, `apps/offline/sw.js`, `docs/index.html`, `docs/app/`, les assets Android embarqués et `apps/desktop/web/`. Les sources sont `apps/offline/`, `docs/index.template.html` et `apps/offline/sw.template.js`.

## Tests et lint

```bash
# Tests de la logique et des vues hors ligne (Node 22+)
node --test tests/offline/*.test.js

# Tests E2E hors ligne dans un vrai Chromium (Playwright)
npm ci
npx playwright install chromium
npm run test:e2e

# Tests de l'application Flask online (dans son environnement virtuel)
cd apps/online
.venv/bin/python -m unittest discover -s ../../tests/online -p 'test_*.py' -v

# Lint / syntaxe / contrôle des fichiers générés et des binaires suivis
python3 scripts/lint.py
```

Les tests E2E Playwright (`tests/e2e/offline.spec.js`) couvrent l’assistant de première configuration, le changement de classe avec conservation des notes, la reprise après échec d’ouverture du stockage et la persistance au rechargement, ainsi que la synchronisation entre deux onglets. Le serveur statique local est démarré automatiquement par Playwright.

Les workflows GitHub Actions `.github/workflows/ci.yml` (tests offline, tests E2E Playwright, tests online, lint), `release.yml` (contrôles qualité complets + build Android depuis les sources sur tag `v*`) et `pages.yml` (publication du site `docs/` généré) automatisent ces contrôles. `scripts/check_version.py` vérifie `versionName`/`versionCode`/`apkSha256` et la cohérence de version entre tags.

## Android

> **Télécharger l’application** : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>

- Page de téléchargement (GitHub Pages) : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>
- Dernière version (GitHub Releases) : <https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases/latest>
- L’APK et l’AAB ne sont plus versionnés : ils sont construits depuis `apps/android/` par `.github/workflows/release.yml` à partir d’un tag `v*`. Voir `documentation/android-apk.md` et `documentation/play-store.md`.
- Politique de confidentialité : `documentation/privacy-policy.md`.
- La clé de signature reste hors dépôt (secrets GitHub Actions ou `~/.cache/gdn-android/`).

## Démarrage rapide (online)
> **Rappel Option A** : l’application online est gelée fonctionnellement. Les Lots 2 et 4 sont livrés (authentification HTTP Basic obligatoire, écoute locale `127.0.0.1` par défaut, `SECRET_KEY` obligatoire, CSP stricte, CSRF sur l’API JSON, journaux JSON corrélés, limitation des tentatives d’authentification, sauvegardes SQLite avant import et via `flask --app app backup-db`). En production, la placer derrière un reverse proxy HTTPS et ne jamais activer `GDN_ALLOW_ANONYMOUS` sur une interface réseau.

```bash
cd apps/online
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Renseigner SECRET_KEY (32+ caractères aléatoires) et GDN_AUTH_USERNAME/GDN_AUTH_PASSWORD
flask --app app db upgrade   # applique les migrations fournies
python app.py
```

Application : http://127.0.0.1:5000 — voir `apps/online/README.md` (sécurité, configuration `.env`, déploiement derrière HTTPS, structure en factory/blueprints/services).

## Notes

- La base n’est plus réinitialisée ni créée automatiquement au démarrage : utiliser uniquement `flask --app app db upgrade`.
- La colonne héritée `student.average` a été supprimée par migration ; les moyennes sont calculées à la volée depuis les notes.
- En ligne, chaque matière a son barème /10 ou /20 ; en hors ligne, chaque matière est rattachée à une classe avec son propre barème, coefficient et arrondi. La moyenne générale est toujours ramenée sur 10.
- La version hors ligne propose la sauvegarde et la restauration JSON complète des données locales (onglet Données), au format compatible avec le contrat partagé.
- API JSON disponible : `/api/export`, `/api/import`, `/api/students`, `/api/subjects`, `/api/grades`, `/api/stats`.
- Les fichiers personnels de la racine (documents, photos, archives, APK téléchargés) sont ignorés par Git.
- Online (exploitation) : journaux JSON sur `stderr` ou `LOG_FILE`, sauvegardes SQLite dans `BACKUP_DIR` (rotation `BACKUP_KEEP`), limitation des échecs Basic `GDN_AUTH_RATE_LIMIT_MAX`/`GDN_AUTH_RATE_LIMIT_WINDOW` ; détails dans `apps/online/README.md`.
