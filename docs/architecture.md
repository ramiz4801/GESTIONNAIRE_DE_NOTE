# Architecture - Gestionnaire de Notes (Online + Offline)

## Objectif
Deux variantes du même produit :
- **Online** (`apps/online`): Flask + DB serveur, mono-utilisateur, accès réseau.
- **Offline** (`apps/offline`): PWA installable, IndexedDB + Service Worker, aucun réseau requis après installation.

## Contrat partagé
- Schéma d'échange online : `shared/schema/data.schema.json` (schemaVersion=1).
- Entités online : Student, Subject(scale 10/20), Grade(value 0..barème de la matière).
- Endpoints online pour interop : `GET /api/export`, `POST /api/import`.
- `coefficient` reste exposé dans le JSON (2 pour /20, 1 pour /10) pour les anciens clients ; l'import accepte `scale` ou l'ancien `coefficient`.

## État actuel
- Socle créé + Online v2 : interface refondue, barème par matière, moyenne générale sur 10, exports Excel/PDF alignés, migrations Flask-Migrate (`apps/online/migrations`).
- Offline PWA : IndexedDB (élèves, matières, notes), Service Worker, barème /10 ou /20 par matière, export XLSX uniquement, avec variantes APK portable et AAB Play Store.
- L’import/export JSON, CSV et Texte a été retiré de la variante offline pour simplifier l’interface ; l’interop JSON reste disponible côté online.
