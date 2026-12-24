"""Factory de l'application Flask Gestionnaire de Notes."""
from __future__ import annotations

from flask import Flask

from .backups import backup_db_command
from .config import (
    BASE_DIR,
    WEAK_SECRET_VALUES,
    Config,
    is_loopback_host,
    load_environment,
)
from .extensions import db, migrate
from .observability import configure_logging, init_request_logging, log_startup
from .security import apply_security_headers, check_basic_auth, get_csrf_token

__all__ = ["create_app", "db", "migrate"]

MIN_SECRET_KEY_LENGTH = 32


def _validate_runtime_config(app: Flask) -> None:
    """Refuse (fail-closed) tout démarrage en configuration non sûre.

    Les tests automatisés (``TESTING=True``) sont dispensés pour pouvoir
    injecter des valeurs dédiées ; la vérification par requête reste active.
    """
    if app.config.get("TESTING"):
        return

    secret = str(app.config.get("SECRET_KEY") or "")
    if (
        secret.strip().lower() in WEAK_SECRET_VALUES
        or secret.startswith("remplacer")
        or len(secret) < MIN_SECRET_KEY_LENGTH
    ):
        raise RuntimeError(
            "SECRET_KEY manquante ou trop faible : définissez une clé aléatoire "
            f"d'au moins {MIN_SECRET_KEY_LENGTH} caractères "
            '(ex. `python3 -c "import secrets; print(secrets.token_hex(32))"`).'
        )

    username = str(app.config.get("AUTH_USERNAME") or "")
    password = str(app.config.get("AUTH_PASSWORD") or "")
    allow_anonymous = bool(app.config.get("AUTH_ALLOW_ANONYMOUS"))
    host = str(app.config.get("HOST") or "127.0.0.1")

    if bool(username) != bool(password):
        raise RuntimeError(
            "GDN_AUTH_USERNAME et GDN_AUTH_PASSWORD doivent être définis ensemble."
        )
    if not (username and password):
        if not allow_anonymous:
            raise RuntimeError(
                "Authentification requise : définissez GDN_AUTH_USERNAME et "
                "GDN_AUTH_PASSWORD (ou GDN_ALLOW_ANONYMOUS=true pour un usage "
                "local uniquement)."
            )
        if not is_loopback_host(host):
            raise RuntimeError(
                "GDN_ALLOW_ANONYMOUS=true n'est autorisé que sur une écoute "
                "locale (HOST=127.0.0.1, localhost ou ::1)."
            )


def create_app(config_object=None) -> Flask:
    load_environment()
    instance_dir = BASE_DIR / "instance"
    instance_dir.mkdir(parents=True, exist_ok=True)
    app = Flask(
        __name__.split(".")[0],
        instance_path=str(instance_dir),
        instance_relative_config=True,
        static_folder=str(BASE_DIR / "static"),
        template_folder=str(BASE_DIR / "templates"),
    )
    app.config.from_object(Config)
    if config_object:
        if isinstance(config_object, dict):
            app.config.update(config_object)
        else:
            app.config.from_object(config_object)

    _validate_runtime_config(app)
    configure_logging(app)

    db.init_app(app)
    migrate.init_app(app, db, directory=str(BASE_DIR / "migrations"))

    from .blueprints import api, web

    app.register_blueprint(web.bp)
    app.register_blueprint(api.bp)
    app.cli.add_command(backup_db_command)

    init_request_logging(app)

    @app.before_request
    def _authenticate():
        return check_basic_auth()

    @app.after_request
    def _security_headers(response):
        return apply_security_headers(response)

    @app.context_processor
    def _inject_helpers():
        return {"csrf_token": get_csrf_token}

    log_startup(app)
    return app
