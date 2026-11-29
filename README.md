# Gestionnaire de Notes - Online + Offline

Ce dépôt contient deux approches du même projet :

- `apps/online/` : version web Flask (avec réseau, mono-utilisateur)
- `apps/offline/` : version PWA hors ligne (à implémenter)
- `shared/schema/` : contrat de données partagé pour import/export

## Démarrage rapide (online)

```bash
cd apps/online
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
flask --app app.py db init   # première fois seulement
flask --app app.py db migrate -m "init"
flask --app app.py db upgrade
python app.py
```

Application: http://localhost:5000

## Notes
- La base n'est plus réinitialisée au démarrage.
- API JSON disponible: `/api/export`, `/api/import`, `/api/students`, `/api/subjects`, `/api/grades`, `/api/stats`.
