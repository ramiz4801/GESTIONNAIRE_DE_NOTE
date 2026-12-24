"""Journalisation structurée (JSON) et identifiant de requête pour l'online."""
from __future__ import annotations

import json
import logging
import re
import sys
import time
import uuid
from datetime import datetime, timezone
from logging.handlers import RotatingFileHandler
from pathlib import Path

from flask import current_app, g, has_request_context, request

from .config import BASE_DIR

REQUEST_ID_HEADER = "X-Request-ID"
_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_LOGGER_NAME = "gdn"


class JsonFormatter(logging.Formatter):
    """Encodage JSON ligne-à-ligne, sans jamais journaliser en-têtes ni corps."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "event": getattr(record, "event", "log"),
            "message": record.getMessage(),
        }
        for key in (
            "request_id",
            "method",
            "path",
            "status",
            "duration_ms",
            "remote_addr",
            "reason",
            "retry_after",
            "auth_mode",
            "host",
            "file",
            "size",
            "sha256",
            "backup_reason",
        ):
            value = getattr(record, key, None)
            if value is not None:
                payload[key] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def configure_logging(app) -> None:
    """Configure le logger ``gdn`` (JSON, stderr ou fichier rotatif)."""
    level_name = str(app.config.get("LOG_LEVEL", "INFO") or "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)
    logger = logging.getLogger(_LOGGER_NAME)
    logger.disabled = False
    logger.setLevel(level)
    logger.propagate = False
    for handler in list(logger.handlers):
        if getattr(handler, "_gdn_handler", False):
            logger.removeHandler(handler)
            handler.close()

    log_file = str(app.config.get("LOG_FILE") or "").strip()
    if log_file:
        path = Path(log_file)
        if not path.is_absolute():
            path = BASE_DIR / path
        path.parent.mkdir(parents=True, exist_ok=True)
        handler = RotatingFileHandler(
            path,
            maxBytes=int(app.config.get("LOG_MAX_BYTES", 5 * 1024 * 1024)),
            backupCount=int(app.config.get("LOG_BACKUP_COUNT", 5)),
            encoding="utf-8",
        )
    else:
        handler = logging.StreamHandler(sys.stderr)
    handler._gdn_handler = True  # type: ignore[attr-defined]
    handler.setFormatter(JsonFormatter())
    handler.setLevel(level)
    logger.addHandler(handler)
    # Aligne le logger Flask sur la même configuration.
    app.logger.setLevel(level)
    app.logger.propagate = False


def log_event(event: str, level: int = logging.INFO, **fields) -> None:
    """Émet un événement structuré depuis une requête (ou hors requête)."""
    extra = {"event": event}
    extra.update({key: value for key, value in fields.items() if value is not None})
    if has_request_context() and "request_id" not in extra:
        request_id = getattr(g, "_gdn_request_id", None)
        if request_id:
            extra["request_id"] = request_id
    logging.getLogger(_LOGGER_NAME).log(level, event, extra=extra)


def init_request_logging(app) -> None:
    """Ajoute l'identifiant de requête et le journal d'accès structuré."""

    @app.before_request
    def _start_request_context():
        incoming = request.headers.get(REQUEST_ID_HEADER, "")
        g._gdn_request_id = incoming if _SAFE_REQUEST_ID.fullmatch(incoming) else uuid.uuid4().hex
        g._gdn_start = time.perf_counter()

    @app.after_request
    def _log_request(response):
        request_id = getattr(g, "_gdn_request_id", None) or uuid.uuid4().hex
        response.headers.setdefault(REQUEST_ID_HEADER, request_id)
        started = getattr(g, "_gdn_start", None)
        duration_ms = round((time.perf_counter() - started) * 1000, 2) if started is not None else 0.0
        status = int(response.status_code)
        if status >= 500:
            level = logging.ERROR
        elif status >= 400:
            level = logging.WARNING
        else:
            level = logging.INFO
        logging.getLogger(_LOGGER_NAME).log(
            level,
            f"{request.method} {request.path} {status}",
            extra={
                "event": "request",
                "request_id": request_id,
                "method": request.method,
                "path": request.path,
                "status": status,
                "duration_ms": duration_ms,
                "remote_addr": request.remote_addr,
            },
        )
        return response


def log_startup(app) -> None:
    """Trace la configuration utile au démarrage, sans aucun secret."""
    username = str(app.config.get("AUTH_USERNAME") or "")
    password = str(app.config.get("AUTH_PASSWORD") or "")
    if username and password:
        auth_mode = "basic"
    elif app.config.get("AUTH_ALLOW_ANONYMOUS"):
        auth_mode = "anonymous-local"
    else:
        auth_mode = "unconfigured"
    log_event(
        "startup",
        auth_mode=auth_mode,
        host=str(app.config.get("HOST") or "127.0.0.1"),
    )
