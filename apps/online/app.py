"""Point d'entrée de l'application Flask Gestionnaire de Notes.

Le schéma de base de données est géré exclusivement par Flask-Migrate :
    flask --app app db upgrade
Aucune création automatique de tables n'est effectuée au démarrage.
"""
from __future__ import annotations

import os

from gdn import create_app

app = create_app()


if __name__ == "__main__":
    debug = os.environ.get("DEBUG", "false").lower() == "true"
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", debug=debug, port=port)
