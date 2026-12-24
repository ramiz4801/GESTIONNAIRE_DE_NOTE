"""Authentification HTTP Basic, jeton CSRF et en-têtes de sécurité."""
from __future__ import annotations

import hmac
import secrets

from flask import abort, current_app, jsonify, request, session

from .config import is_loopback_host


def get_csrf_token() -> str:
    token = session.get("_csrf_token")
    if not token:
        token = secrets.token_urlsafe(32)
        session["_csrf_token"] = token
    return token


def _same_secret(supplied: str, expected: str) -> bool:
    return hmac.compare_digest(
        str(supplied).encode("utf-8"),
        str(expected).encode("utf-8"),
    )


def validate_csrf() -> None:
    if not current_app.config.get("CSRF_ENABLED", True):
        return
    if request.method in {"GET", "HEAD", "OPTIONS", "TRACE"}:
        return
    expected = session.get("_csrf_token", "")
    supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token") or ""
    if not expected or not supplied or not _same_secret(supplied, expected):
        abort(400, description="Jeton CSRF invalide ou expiré.")


def _auth_response(status: int, message: str):
    if request.blueprint == "api" or request.path.startswith("/api/"):
        response = jsonify({"error": message})
    else:
        response = current_app.response_class(message, mimetype="text/plain")
    response.status_code = status
    if status == 401:
        response.headers["WWW-Authenticate"] = 'Basic realm="Gestionnaire de Notes"'
    return response


def check_basic_auth():
    """Contrôle l'accès : authentification obligatoire par défaut.

    - identifiants définis : HTTP Basic exigé (401 si absent ou incorrect) ;
    - aucun identifiant : accès refusé (503) sauf dérogation explicite
      ``AUTH_ALLOW_ANONYMOUS`` pour un usage local ;
    - configuration partielle (identifiant sans mot de passe ou inverse) :
      accès refusé (503).
    """
    username = str(current_app.config.get("AUTH_USERNAME", "") or "")
    password = str(current_app.config.get("AUTH_PASSWORD", "") or "")
    allow_anonymous = bool(current_app.config.get("AUTH_ALLOW_ANONYMOUS", False))

    if not username and not password:
        if allow_anonymous and is_loopback_host(
            current_app.config.get("HOST", "127.0.0.1")
        ):
            return None
        return _auth_response(503, "Authentification non configurée.")
    if not username or not password:
        return _auth_response(503, "Authentification mal configurée.")

    auth = request.authorization
    valid = bool(
        auth
        and auth.username
        and auth.password
        and _same_secret(auth.username, username)
        and _same_secret(auth.password, password)
    )
    if valid:
        return None
    return _auth_response(401, "Authentication required")


def apply_security_headers(response):
    if not current_app.config.get("SECURITY_HEADERS", True):
        return response
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy", "geolocation=(), microphone=(), camera=()"
    )
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    # Politique stricte : aucun script ni style inline (tout passe par
    # static/main.js et static/style.css).
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; "
        "img-src 'self' data:; "
        "style-src 'self'; "
        "script-src 'self'; "
        "font-src 'self'; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none'",
    )
    if request.is_secure:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response
