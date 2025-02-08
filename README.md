# Système de Gestion des Notes

Une application web Flask pour gérer les notes des étudiants avec visualisation graphique et export des données.

## Fonctionnalités

- Gestion des étudiants et des matières
- Ajout et modification des notes
- Visualisation graphique des moyennes
- Export des résultats en Excel et PDF
- Interface utilisateur intuitive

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
- Validation des données entrantes
- Gestion des erreurs et logging
- Limite de taille des requêtes
