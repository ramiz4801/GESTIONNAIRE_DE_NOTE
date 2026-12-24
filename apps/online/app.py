"""Point d'entrée de l'application Flask Gestionnaire de Notes.

Le schéma de base de données est géré exclusivement par Flask-Migrate :
    flask --app app db upgrade
Aucune création automatique de tables n'est effectuée au démarrage.
"""
from __future__ import annotations

from gdn import create_app
from gdn.config import is_loopback_host

app = create_app()


if __name__ == "__main__":
    host = str(app.config.get("HOST") or "127.0.0.1")
    port = int(app.config.get("PORT") or 5000)
    debug = bool(app.config.get("DEBUG"))
    if debug and not is_loopback_host(host):
        raise SystemExit(
            "DEBUG=true est interdit sur une écoute réseau non locale "
            "(utilisez HOST=127.0.0.1 ou désactivez DEBUG)."
        )
    app.run(host=host, debug=debug, port=port)
