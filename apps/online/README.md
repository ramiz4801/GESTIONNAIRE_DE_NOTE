# Système de Gestion des Notes (online)

Application web Flask mono-utilisateur : gestion des élèves, matières, notes, résultats, graphiques et exports Excel/PDF.

> **Statut : legacy / gelée fonctionnellement (Option A).** L'application online n'évolue plus fonctionnellement : la version offline (`apps/offline`) est la source de vérité. Le contrat partagé est limité au socle `students` / `subjects` / `grades`. Le **Lot 2** de durcissement sécurité est livré : authentification HTTP Basic obligatoire par défaut, écoute locale `127.0.0.1`, `SECRET_KEY` obligatoire et robuste, CSP stricte sans `unsafe-inline`, CSRF sur les formulaires et l'API JSON. Le **Lot 4** d'observabilité et d'exploitation est livré : journaux JSON corrélés par `X-Request-ID`, limitation des tentatives d'authentification échouées, sauvegardes SQLite cohérentes (avant import et via `flask backup-db`) avec rotation.

### Import offline → online : pertes attendues
`POST /api/import` valide le contrat puis ne conserve que :
- élèves : `id`, `name` ;
- matières : `id`, `name`, `scale` (`coefficient` est recalculé du barème) ;
- notes : `id`, `student_id`, `subject_id`, `value`, `created_at`.

Sont volontairement ignorés (extension hors ligne) : `classes`, `class_id`, `school_year`, `sex`, `birthdate`, `notes` des élèves, `counts`, `rounding`, `coefficient` libre, `settings` (`schoolYears`, `activeSchoolYear`) et `class_subjects`. Un aller-retour offline → online → offline n'est donc pas fidèle ; la sauvegarde/restauration complète se fait côté offline.

## Architecture

```
apps/online/
├── app.py                 # point d'entrée (app = create_app())
├── gdn/
│   ├── __init__.py        # factory create_app(), enregistrement blueprints/sécurité
│   ├── config.py          # configuration (env, secrets, options, validation loopback)
│   ├── extensions.py      # db, migrate
│   ├── models.py          # Student, Subject, Grade (sans colonne average)
│   ├── security.py        # Basic Auth obligatoire, CSRF, limitation des tentatives, CSP et en-têtes de sécurité
│   ├── observability.py   # journaux JSON structurés et corrélation X-Request-ID
│   ├── rate_limit.py      # fenêtre glissante des échecs d'authentification
│   ├── backups.py         # sauvegardes SQLite cohérentes, rotation, commande backup-db
│   ├── blueprints/
│   │   ├── web.py         # pages et formulaires
│   │   └── api.py         # API JSON /api/*
│   └── services/
│       ├── grades.py      # calculs moyennes, statistiques, graphique
│       ├── exports.py     # génération Excel et PDF
│       └── contract.py    # validation du contrat partagé shared/schema
├── migrations/            # migrations Alembic (Flask-Migrate)
├── static/, templates/
└── requirements.txt
```

## Installation et démarrage

```bash
cd apps/online
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Éditer .env : SECRET_KEY, GDN_AUTH_USERNAME, GDN_AUTH_PASSWORD
flask --app app db upgrade   # applique les migrations, aucune création automatique de tables
python app.py                # écoute locale http://127.0.0.1:5000
```

L'application **refuse de démarrer** si `SECRET_KEY` est absente, factice ou fait moins de 32 caractères, ou si l'authentification n'est pas configurée (sauf dérogation locale explicite `GDN_ALLOW_ANONYMOUS=true` sur une écoute loopback).

Accès : http://127.0.0.1:5000 (identifiants HTTP Basic).

## Configuration et sécurité

Variables d’environnement principales (fichier `.env` ou environnement du service) :

| Variable | Rôle |
| --- | --- |
| `SECRET_KEY` | **Obligatoire** : clé aléatoire d'au moins 32 caractères (`python3 -c "import secrets; print(secrets.token_hex(32))"`). Une valeur vide, factice ou trop courte bloque le démarrage. |
| `DATABASE_URL` | URL SQLAlchemy (SQLite par défaut dans `instance/grades.db`). |
| `GDN_AUTH_USERNAME` / `GDN_AUTH_PASSWORD` | **Obligatoires par défaut** : identifiants HTTP Basic (`401` si absents ou erronés, `503` si la configuration est absente ou partielle). |
| `GDN_ALLOW_ANONYMOUS` | Dérogation de développement **local uniquement** (`false` par défaut) : autorise l'accès sans authentification uniquement si `HOST` est une adresse loopback ; refusée au démarrage sinon. |
| `HOST` | Interface d'écoute (`127.0.0.1` par défaut). Ne pas exposer directement : placer derrière un reverse proxy HTTPS. |
| `CSRF_ENABLED` | Jeton CSRF sur les formulaires **et l'API JSON** (`true` par défaut). |
| `SESSION_COOKIE_SECURE` | Cookies `Secure` derrière HTTPS (à activer en production). |
| `PORT`, `DEBUG` | Écoute et mode debug (`DEBUG=true` est refusé sur une écoute non locale). |
| `GDN_AUTH_RATE_LIMIT_MAX` / `GDN_AUTH_RATE_LIMIT_WINDOW` | Limitation des échecs HTTP Basic par IP sur une fenêtre glissante (5 tentatives / 60 s par défaut ; `MAX=0` désactive). Au-delà : `429` avec `Retry-After`. |
| `LOG_LEVEL` | Niveau du journal `gdn` (`INFO` par défaut). |
| `LOG_FILE` | Vide = sortie JSON sur `stderr` ; sinon fichier rotatif (chemin relatif à `apps/online` ou absolu). |
| `LOG_MAX_BYTES` / `LOG_BACKUP_COUNT` | Taille maximale et nombre d'archives du fichier de log rotatif (5 Mio / 5 par défaut). |
| `BACKUP_DIR` | Répertoire des sauvegardes SQLite (`instance/backups` par défaut). |
| `BACKUP_KEEP` | Nombre de sauvegardes conservées par rotation (7 par défaut). |
| `BACKUP_BEFORE_IMPORT` | Sauvegarde automatique avant chaque import `POST /api/import` réussi (`true` par défaut). |

Protections intégrées :

- authentification HTTP Basic obligatoire par défaut, comparaison en temps constant, échec fermé (`503`) si les identifiants sont absents ou partiels, limitation des tentatives échouées (`429` + `Retry-After`) ;
- jetons CSRF sur tous les formulaires POST et toutes les requêtes API mutantes (`POST`/`PUT`/`PATCH`/`DELETE`) : champ `csrf_token` (formulaire) ou en-tête `X-CSRF-Token` (API JSON) ; le jeton est exposé dans `<meta name="csrf-token">` ;
- politique CSP stricte : `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, sans `unsafe-inline` ; aucun script ni gestionnaire d'événement inline dans les templates (tout le comportement est dans `static/main.js`) ;
- en-têtes `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, HSTS en HTTPS ;
### Observabilité et exploitation (Lot 4)

- **Journaux JSON** : chaque requête produit une ligne JSON sur le logger `gdn` (`ts`, `level`, `logger`, `event`, `message`, `request_id`, `method`, `path`, `status`, `duration_ms`, `remote_addr`), complétée par les événements `startup`, `auth_failed`, `auth_denied`, `auth_rate_limited`, `backup_created`, `backup_skipped`. Les en-têtes `Authorization`, les mots de passe, la clé de session et les corps de requête ne sont jamais journalisés.
- **Corrélation** : un `X-Request-ID` entrant sûr (`[A-Za-z0-9._-]{1,64}`) est conservé et renvoyé dans la réponse ; sinon un identifiant est généré. Les journaux d'une même requête partagent cet identifiant.
- **Limitation des tentatives** : fenêtre glissante en mémoire par adresse IP et par processus ; une authentification réussie remet le compteur à zéro. En déploiement multi-workers, compléter par une limitation au niveau du reverse proxy (par exemple `limit_req` nginx ou `rate_limit` Caddy).
- **Sauvegardes SQLite** : copie cohérente via l'API backup de SQLite, vérifiée par `PRAGMA quick_check`, avec empreinte SHA-256 et rotation `BACKUP_KEEP`. Une sauvegarde `pre-import` est créée avant chaque import valide (désactivable par `BACKUP_BEFORE_IMPORT=false`). Pour une sauvegarde manuelle :

```bash
flask --app app backup-db --reason manual
```

- **Restauration** : arrêter l'application, sauvegarder la base courante, copier le fichier choisi vers `instance/grades.db` (ou `DATABASE_URL`), relancer `flask --app app db upgrade`, puis vérifier les données et les journaux. Les sauvegardes ne concernent que SQLite ; avec un autre SGBD, la sauvegarde est ignorée et signalée (`backup_skipped`).

### Déploiement réseau (derrière un reverse proxy HTTPS)

```bash
# Exemple : gunicorn lié à la boucle locale, TLS terminé par nginx/Caddy
gunicorn --workers 2 --bind 127.0.0.1:5000 app:app
```

- définir `SECRET_KEY`, `GDN_AUTH_USERNAME`, `GDN_AUTH_PASSWORD` et `SESSION_COOKIE_SECURE=true` ;
- laisser `HOST=127.0.0.1` et `GDN_ALLOW_ANONYMOUS=false` ;
- définir `LOG_FILE` et `BACKUP_DIR` hors du répertoire de code si l'application tourne avec un compte restreint ;
- ne publier que le reverse proxy HTTPS, jamais le port applicatif.

### Développement local sans authentification

Réservé à une machine locale :

```bash
# Dans .env : SECRET_KEY=... et
GDN_ALLOW_ANONYMOUS=true
HOST=127.0.0.1
```

Toute tentative d'utiliser `GDN_ALLOW_ANONYMOUS=true` avec une écoute non locale (`0.0.0.0`, IP publique…) est refusée au démarrage.

## Base de données et migrations

La base est gérée exclusivement par Alembic :

```bash
flask --app app db upgrade
```

Révisions : `0001_baseline` → `32b40d7d1b36` (barème par matière) → `7a1c9e4d2b10` (suppression de la colonne calculée `student.average`). Les moyennes sont calculées à la volée depuis les notes.

## Tests et lint

Depuis la racine du dépôt :

```bash
apps/online/.venv/bin/python -m unittest discover -s tests/online -p 'test_*.py' -v
/tmp/opencode/tools/node --test tests/offline/*.test.js   # ou `node --test` si Node est installé
python3 scripts/lint.py
```

Les tests online couvrent pages, CSRF (formulaires et API JSON), CRUD élèves/matières/notes, conversion de barème, moyennes pondérées, classement, exports Excel/PDF, API JSON (aller-retour, ancien format `coefficient`, import invalide sans effet de bord), authentification Basic et échec fermé, refus de démarrage sur configuration non sûre, écoute locale par défaut, CSP stricte sans script inline, en-têtes de sécurité, contrat partagé et migration sans `average`. `tests/online/test_operations.py` couvre la journalisation JSON et la corrélation `X-Request-ID`, la limitation des tentatives (`429`, réinitialisation après succès, fenêtre glissante), les sauvegardes SQLite (cohérence, rotation, CLI `backup-db`, sauvegarde avant import, import invalide sans sauvegarde) et la validation des variables numériques.

## API JSON

- `GET /api/export`, `POST /api/import` (contrat `shared/schema/data.schema.json`)
- `GET/POST /api/students`, `/api/subjects`, `/api/grades`
- `GET /api/stats`

Toute requête API mutante exige un jeton CSRF valide dans l'en-tête `X-CSRF-Token` (récupérable depuis `<meta name="csrf-token">` après authentification ; le jeton est lié au cookie de session).
