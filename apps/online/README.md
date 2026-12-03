# Système de Gestion des Notes

Une application web Flask pour gérer les notes des étudiants avec visualisation graphique et export des données.

## Fonctionnalités

- Gestion des étudiants et des matières
- Barème /10 ou /20 choisi pour chaque matière, modifiable (les notes de la matière sont converties)
- Moyenne générale toujours sur 10 : matière /20 coefficient 2, matière /10 coefficient 1, plafond 10/10
- Ajout et suppression des notes (pas d’écran de modification dédié)
- Classement des élèves et visualisation graphique des moyennes
- Export des résultats en Excel (non pondéré, barème rappelé dans les en-têtes) et PDF
- Page « À propos » avec photo, nom, titre, ville et email du créateur (sans téléphone ni CV)
- API JSON conservée pour l’interopérabilité (`/api/export`, `/api/import`)

## Installation

1. Cloner le repository
2. Créer un environnement virtuel :
   ```bash
   python -m venv venv
   source venv/bin/activate  # Linux/Mac
   venv\Scripts\activate     # Windows
   ```
3. Installer les dépendances :
   ```bash
   pip install -r requirements.txt
   ```

## Configuration

- Configurer les variables d'environnement (optionnel) :
  - `SECRET_KEY` : Clé secrète pour la sécurité de l'application
  - `DATABASE_URL` : URL de la base de données (par défaut : SQLite)
  - `PORT` : Port d'écoute (par défaut : 5000)

## Base de données et migrations

Le schéma est versionné avec Flask-Migrate (Alembic) :

```bash
flask --app app db upgrade
```

La migration `bareme par matiere` ajoute la colonne `subject.scale` (valeur par défaut 20) et supprime l'ancien `coefficient`. Pour un déploiement existant, sauvegarder la base avant de lancer la migration.

## Utilisation

1. Démarrer l'application :
   ```bash
   python app.py
   ```
2. Accéder à l'application dans votre navigateur : `http://localhost:5000`

## Structure du Projet

```
project/
├── app.py              # Application principale
├── requirements.txt    # Dépendances
├── static/            # Fichiers statiques
├── templates/         # Templates HTML
└── instance/         # Base de données SQLite
```

## Sécurité

- Protection contre les injections SQL avec SQLAlchemy
- Validation des données entrantes (formulaires et import JSON : notes comprises entre 0 et le barème de la matière, références et barèmes cohérents)
- Gestion des erreurs et logging
- Limite de taille des requêtes

## Validation

- 47 contrôles automatisés (routes, page « À propos », calculs /10, conversions de barème, Excel, PDF, API JSON aller-retour et ancien format `coefficient`) exécutés avec le client de test Flask.
- Migrations appliquées sur SQLite : `0001_baseline` puis `32b40d7d1b36` (ajout de `scale`, suppression de `coefficient`).
