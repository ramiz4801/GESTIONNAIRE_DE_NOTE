# Gestionnaire de Notes - Offline (PWA)

Application installable, utilisable **sans réseau** après premier chargement.

## Fonctionnalités
- Stockage local: IndexedDB (élèves, matières, notes, coefficients).
- Offline: Service Worker + cache des assets.
- Import/Export JSON compatible avec le contrat `shared/schema/data.schema.json` (schemaVersion 1).
- Calcul de moyennes par élève/matière et statistiques de classe.

## Lancer en local
Le Service Worker nécessite HTTP/HTTPS (pas `file://`).

```bash
cd apps/offline
python -m http.server 8080
```
Puis ouvrir http://localhost:8080

## Import/Export interop online
- Exporter ici -> importer dans `apps/online` via `POST /api/import`.
- Exporter depuis online `GET /api/export` -> importer ici via le bouton "Importer JSON".
