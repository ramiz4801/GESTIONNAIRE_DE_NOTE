"""Factory de l'application Flask Gestionnaire de Notes."""
from __future__ import annotations

import logging
import os

from flask import Flask

from .config import BASE_DIR, Config, load_environment
from .extensions import db, migrate
from .security import apply_security_headers, check_basic_auth, get_csrf_token

__all__ = ["create_app", "db", "migrate"]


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

    logging.basicConfig(level=logging.INFO)

    db.init_app(app)
    migrate.init_app(app, db, directory=str(BASE_DIR / "migrations"))

    from .blueprints import api, web

    app.register_blueprint(web.bp)
    app.register_blueprint(api.bp)

    @app.before_request
    def _authenticate():
        return check_basic_auth()

    @app.after_request
    def _security_headers(response):
        return apply_security_headers(response)

    @app.context_processor
    def _inject_helpers():
        return {"csrf_token": get_csrf_token}

    return app
