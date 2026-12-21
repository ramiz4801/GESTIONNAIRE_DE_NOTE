"""Configuration de l'application Flask Gestionnaire de Notes."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


class Config:
    """Configuration par défaut, surchargeable par variables d'environnement."""

    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-change-me")
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL",
        f"sqlite:///{BASE_DIR / 'instance' / 'grades.db'}",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    MAX_CONTENT_LENGTH = 16 * 1024 * 1024

    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = _env_bool("SESSION_COOKIE_SECURE")
    REMEMBER_COOKIE_SECURE = _env_bool("SESSION_COOKIE_SECURE")

    # Authentification HTTP Basic optionnelle (recommandée en production).
    AUTH_USERNAME = os.environ.get("GDN_AUTH_USERNAME", "")
    AUTH_PASSWORD = os.environ.get("GDN_AUTH_PASSWORD", "")

    # Protection CSRF des formulaires (jeton de session).
    CSRF_ENABLED = _env_bool("CSRF_ENABLED", True)

    # En-têtes de sécurité.
    SECURITY_HEADERS = True


def load_environment() -> None:
    load_dotenv(BASE_DIR / ".env")
