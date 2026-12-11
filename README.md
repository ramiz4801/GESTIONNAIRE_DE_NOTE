# Gestionnaire de Notes - Online + Offline

Ce dépôt contient deux approches du même projet :

- `apps/online/` : version web Flask (avec réseau, mono-utilisateur)
- `apps/offline/` : version PWA installable, utilisable hors ligne
- `shared/schema/` : contrat de données partagé pour import/export

## Android

> **Télécharger l’application** : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>

- Page de téléchargement (GitHub Pages) : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>
- Dernière version (GitHub Releases) : <https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases/latest>
- APK universel signé à diffuser : `apps/android/release/gestionnaire-notes-universal.apk` — voir `docs/android-apk.md`.
- AAB signé pour Play Store : `apps/android/release/gestionnaire-notes-play-store.aab` — voir `docs/play-store.md`.
- Politique de confidentialité : `docs/privacy-policy.md`.
- Publication automatique : pousser un tag `v*` déclenche `.github/workflows/release.yml`.

## Démarrage rapide (online)

```bash
cd apps/online
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
flask --app app db upgrade   # applique les migrations fournies
python app.py
```

Application: http://localhost:5000

## Notes
- La base n'est plus réinitialisée au démarrage.
- Les migrations Flask-Migrate sont versionnées dans `apps/online/migrations/`.
- En ligne, chaque matière a son barème /10 ou /20 ; en hors ligne, chaque matière est rattachée à une classe avec son propre barème, coefficient et arrondi. La moyenne générale est toujours ramenée sur 10.
- API JSON disponible: `/api/export`, `/api/import`, `/api/students`, `/api/subjects`, `/api/grades`, `/api/stats`.
