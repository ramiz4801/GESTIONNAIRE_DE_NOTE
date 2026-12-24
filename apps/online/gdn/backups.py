"""Sauvegardes cohérentes de la base SQLite (rotation et restauration)."""
from __future__ import annotations

import hashlib
import logging
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import click
from flask import current_app
from flask.cli import with_appcontext

from .config import BASE_DIR
from .extensions import db
from .observability import log_event


def backup_dir() -> Path:
    configured = str(current_app.config.get("BACKUP_DIR") or "").strip()
    if not configured:
        return Path(current_app.instance_path) / "backups"
    path = Path(configured)
    if not path.is_absolute():
        path = BASE_DIR / path
    return path


def _safe_reason(reason: str) -> str:
    cleaned = re.sub(r"[^a-z0-9-]+", "-", str(reason or "manual").lower()).strip("-")
    return cleaned or "manual"


def create_database_backup(reason: str = "manual") -> Path | None:
    """Crée une copie SQLite cohérente (API backup) et applique la rotation.

    Retourne le chemin du fichier créé, ou ``None`` si le SGBD n'est pas SQLite.
    """
    engine = db.engine
    if engine.dialect.name != "sqlite":
        log_event(
            "backup_skipped",
            level=logging.WARNING,
            backup_reason=reason,
            reason="unsupported_dialect",
        )
        return None

    directory = backup_dir()
    directory.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
    destination = directory / f"gdn-{timestamp}-{_safe_reason(reason)}.db"

    raw = engine.raw_connection()
    try:
        source = getattr(raw, "driver_connection", raw)
        target = sqlite3.connect(destination)
        try:
            source.backup(target)
        finally:
            target.close()
    except Exception:
        destination.unlink(missing_ok=True)
        raise
    finally:
        raw.close()

    try:
        check = sqlite3.connect(destination)
        try:
            status = check.execute("PRAGMA quick_check").fetchone()
        finally:
            check.close()
        if not status or status[0] != "ok":
            raise sqlite3.DatabaseError("Sauvegarde corrompue.")
    except Exception:
        destination.unlink(missing_ok=True)
        raise

    keep = max(1, int(current_app.config.get("BACKUP_KEEP", 7)))
    backups = sorted(
        directory.glob("gdn-*.db"),
        key=lambda path: (path.stat().st_mtime_ns, path.name),
        reverse=True,
    )
    for stale in backups[keep:]:
        stale.unlink(missing_ok=True)

    digest = hashlib.sha256(destination.read_bytes()).hexdigest()
    log_event(
        "backup_created",
        file=str(destination),
        size=destination.stat().st_size,
        sha256=digest,
        backup_reason=reason,
    )
    return destination


@click.command("backup-db")
@click.option("--reason", default="manual", show_default=True, help="Motif consigné dans le journal.")
@with_appcontext
def backup_db_command(reason: str) -> None:
    """Crée une sauvegarde SQLite dans BACKUP_DIR (rotation BACKUP_KEEP)."""
    try:
        path = create_database_backup(reason=reason)
    except Exception as exc:
        raise click.ClickException(f"Sauvegarde impossible : {exc}") from exc
    if path is None:
        raise click.ClickException("Sauvegarde indisponible : seule SQLite est prise en charge.")
    click.echo(f"Sauvegarde créée : {path}")
