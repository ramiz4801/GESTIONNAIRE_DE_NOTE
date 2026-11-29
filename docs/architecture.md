# Architecture - Gestionnaire de Notes (Online + Offline)

## Objectif
Deux variantes du même produit :
- **Online** (`apps/online`): Flask + DB serveur, mono-utilisateur, accès réseau.
- **Offline** (`apps/offline`): PWA installable, IndexedDB + Service Worker, aucun réseau requis après installation.

## Contrat partagé
- Schéma d'échange: `shared/schema/data.schema.json` (schemaVersion=1).
- Entités: Student, Subject(coefficient), Grade(value 0..20).
- Endpoints online pour interop: `GET /api/export`, `POST /api/import`.

## État actuel
- Socle créé + Online v1 refactorisé (pas de reset DB au démarrage, config env, migrations prêtes via Flask-Migrate, API JSON basique).
- Offline PWA: à implémenter (phase suivante).
