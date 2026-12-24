"""Configuration de l'application Flask Gestionnaire de Notes."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
WEAK_SECRET_VALUES = {
    "",
    "secret",
    "change-me",
    "change-me-in-production",
    "dev-change-me",
}


def load_environment() -> None:
    load_dotenv(BASE_DIR / ".env")


# Chargé avant la définition de Config pour que les variables du fichier .env
# soient prises en compte dès l'évaluation des attributs de classe.
load_environment()


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int, minimum: int = 0) -> int:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise RuntimeError(f"{name} doit être un entier (valeur reçue : {raw!r}).") from exc
    if value < minimum:
        raise RuntimeError(f"{name} doit être supérieur ou égal à {minimum}.")
    return value


def is_loopback_host(host: str) -> bool:
    return str(host or "").strip().lower() in LOOPBACK_HOSTS


class Config:
    """Configuration par défaut, surchargeable par variables d'environnement."""

    # Aucune valeur par défaut exploitable : la clé doit être fournie
    # explicitement (voir la validation dans create_app).
    SECRET_KEY = os.environ.get("SECRET_KEY", "")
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

    # Authentification HTTP Basic obligatoire par défaut.
    AUTH_USERNAME = os.environ.get("GDN_AUTH_USERNAME", "")
    AUTH_PASSWORD = os.environ.get("GDN_AUTH_PASSWORD", "")
    # Dérogation explicite pour le développement local uniquement (écoute
    # loopback et aucune exposition réseau).
    AUTH_ALLOW_ANONYMOUS = _env_bool("GDN_ALLOW_ANONYMOUS")

    # Écoute locale par défaut : l'exposition réseau passe par un reverse proxy
    # HTTPS, jamais par une écoute directe sur 0.0.0.0.
    HOST = os.environ.get("HOST", "127.0.0.1")
    PORT = int(os.environ.get("PORT", "5000"))
    DEBUG = _env_bool("DEBUG")

    # Protection CSRF des formulaires et des requêtes API mutantes.
    CSRF_ENABLED = _env_bool("CSRF_ENABLED", True)

    # En-têtes de sécurité.
    SECURITY_HEADERS = True

    # Journalisation structurée (JSON) : stderr par défaut, fichier rotatif en option.
    LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO").upper()
    LOG_FILE = os.environ.get("LOG_FILE", "")
    LOG_MAX_BYTES = _env_int("LOG_MAX_BYTES", 5 * 1024 * 1024, minimum=1024)
    LOG_BACKUP_COUNT = _env_int("LOG_BACKUP_COUNT", 5, minimum=1)

    # Limitation des tentatives d'authentification échouées (par IP, par processus).
    AUTH_RATE_LIMIT_MAX = _env_int("GDN_AUTH_RATE_LIMIT_MAX", 5, minimum=0)
    AUTH_RATE_LIMIT_WINDOW = _env_int("GDN_AUTH_RATE_LIMIT_WINDOW", 60, minimum=1)

    # Sauvegardes SQLite (avant import destructif et via `flask backup-db`).
    BACKUP_DIR = os.environ.get("BACKUP_DIR", "")
    BACKUP_KEEP = _env_int("BACKUP_KEEP", 7, minimum=1)
    BACKUP_BEFORE_IMPORT = _env_bool("BACKUP_BEFORE_IMPORT", True)
