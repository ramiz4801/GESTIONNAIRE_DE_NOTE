# Système de Gestion des Notes (online)

Application web Flask mono-utilisateur : gestion des élèves, matières, notes, résultats, graphiques et exports Excel/PDF.

> **Statut : legacy / gelée fonctionnellement (Option A).** L'application online n'évolue plus fonctionnellement : la version offline (`apps/offline`) est la source de vérité. Le contrat partagé est limité au socle `students` / `subjects` / `grades`. Avant toute exposition réseau, le durcissement sécurité (Lot 2 : authentification par défaut, bind restreint, secret obligatoire, CSP) reste à réaliser.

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
│   ├── config.py          # configuration (env, secrets, options)
│   ├── extensions.py      # db, migrate
│   ├── models.py          # Student, Subject, Grade (sans colonne average)
│   ├── security.py        # Basic Auth optionnelle, CSRF, en-têtes de sécurité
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
flask --app app db upgrade   # applique les migrations, aucune création automatique de tables
python app.py
```

Accès : http://localhost:5000

## Configuration et sécurité

Variables d’environnement principales :

| Variable | Rôle |
| --- | --- |
| `SECRET_KEY` | Clé de session Flask (à définir en production). |
| `DATABASE_URL` | URL SQLAlchemy (SQLite par défaut dans `instance/grades.db`). |
| `GDN_AUTH_USERNAME` / `GDN_AUTH_PASSWORD` | Active une authentification HTTP Basic si les deux sont définies. |
| `CSRF_ENABLED` | Jeton CSRF sur les formulaires (`true` par défaut). |
| `SESSION_COOKIE_SECURE` | Cookies `Secure` derrière HTTPS. |
| `PORT`, `DEBUG` | Écoute et mode debug. |

Protections intégrées :

- jetons CSRF sur tous les formulaires POST (champ `csrf_token`, ou en-tête `X-CSRF-Token`) ;
- en-têtes `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS en HTTPS ;
- validation stricte des formulaires et du contrat JSON partagé avant tout import (un import invalide ne modifie pas la base).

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

Les tests online couvrent pages, CSRF, CRUD élèves/matières/notes, conversion de barème, moyennes pondérées, classement, exports Excel/PDF, API JSON (aller-retour, ancien format `coefficient`, import invalide sans effet de bord), authentification Basic, en-têtes de sécurité, contrat partagé et migration sans `average`.

## API JSON

- `GET /api/export`, `POST /api/import` (contrat `shared/schema/data.schema.json`)
- `GET/POST /api/students`, `/api/subjects`, `/api/grades`
- `GET /api/stats`
