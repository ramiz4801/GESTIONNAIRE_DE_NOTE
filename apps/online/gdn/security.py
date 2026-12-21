"""Authentification optionnelle, jeton CSRF et en-têtes de sécurité."""
from __future__ import annotations

import hmac
import secrets

from flask import abort, current_app, jsonify, request, session


def get_csrf_token() -> str:
    token = session.get("_csrf_token")
    if not token:
        token = secrets.token_urlsafe(32)
        session["_csrf_token"] = token
    return token


def validate_csrf() -> None:
    if not current_app.config.get("CSRF_ENABLED", True):
        return
    if request.method in {"GET", "HEAD", "OPTIONS", "TRACE"}:
        return
    expected = session.get("_csrf_token", "")
    supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token") or ""
    if not expected or not supplied or not hmac.compare_digest(str(expected), str(supplied)):
        abort(400, description="Jeton CSRF invalide ou expiré.")


def check_basic_auth():
    """Retourne une réponse 401 si l'authentification est configurée et absente."""
    username = current_app.config.get("AUTH_USERNAME", "")
    password = current_app.config.get("AUTH_PASSWORD", "")
    if not username or not password:
        return None
    auth = request.authorization
    valid = bool(
        auth
        and auth.username
        and auth.password
        and hmac.compare_digest(str(auth.username), str(username))
        and hmac.compare_digest(str(auth.password), str(password))
    )
    if valid:
        return None
    if request.blueprint == "api" or request.path.startswith("/api/"):
        response = jsonify({"error": "Authentication required"})
    else:
        response = current_app.response_class(
            "Authentification requise.", mimetype="text/plain"
        )
    response.status_code = 401
    response.headers["WWW-Authenticate"] = 'Basic realm="Gestionnaire de Notes"'
    return response


def apply_security_headers(response):
    if not current_app.config.get("SECURITY_HEADERS", True):
        return response
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy", "geolocation=(), microphone=(), camera=()"
    )
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; "
        "img-src 'self' data:; "
        "style-src 'self' 'unsafe-inline'; "
        "script-src 'self' 'unsafe-inline'; "
        "font-src 'self'; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "frame-ancestors 'none'",
    )
    if request.is_secure:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response
