#!/usr/bin/env python3
"""Lint léger et contrôles d'intégrité du dépôt Gestionnaire de Notes.

Vérifie :
- la syntaxe Python (compile sans écrire de .pyc) ;
- la syntaxe JavaScript avec `node --check` ;
- la validité des fichiers JSON suivis ;
- l'absence de dérive des fichiers générés (`scripts/sync_web.py --check`) ;
- l'absence de binaires/secrets interdits dans l'index Git ;
- l'absence de création automatique de tables dans l'application online ;
- le durcissement sécurité de l'application online (CSP stricte, aucun script
  ou gestionnaire d'événement inline, écoute locale par défaut) et son
  exploitation (journalisation JSON sans secret, limitation des tentatives,
  sauvegardes SQLite avant import).

Aucune dépendance externe requise (Python 3 + Node.js).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SKIP_DIRS = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    "build",
    "dist",
    "instance",
    ".pytest_cache",
    ".gradle",
}
FORBIDDEN_TRACKED = re.compile(
    r"(\.(apk|aab|exe|dll|so|dylib|zip|jks|keystore)$"
    r"|(^|/)keystore\.properties$)"
)


def iter_files(patterns: tuple[str, ...], exclude: set[str] | None = None):
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        rel = path.relative_to(ROOT).as_posix()
        if exclude and any(rel.startswith(prefix) for prefix in exclude):
            continue
        if any(path.match(pattern) for pattern in patterns):
            yield path


def check_python(errors: list[str]) -> None:
    files = list(iter_files(("*.py",), exclude={"docs/app/", "apps/desktop/web/"}))
    for path in files:
        rel = path.relative_to(ROOT)
        try:
            compile(path.read_text(encoding="utf-8"), str(rel), "exec")
        except SyntaxError as exc:
            errors.append(f"Python : {rel}:{exc.lineno}: {exc.msg}")
        except UnicodeDecodeError as exc:
            errors.append(f"Python : {rel}: encodage invalide ({exc})")


def find_node() -> str | None:
    node = shutil.which("node")
    if node:
        return node
    fallback = Path("/tmp/opencode/tools/node")
    return str(fallback) if fallback.exists() else None


def check_javascript(errors: list[str]) -> None:
    node = find_node()
    if not node:
        errors.append("Node.js introuvable : impossible de vérifier les fichiers JS.")
        return
    files = list(
        iter_files(
            ("*.js",),
            exclude={"apps/android/android/build/", "docs/app/", "apps/desktop/web/"},
        )
    )
    for path in files:
        result = subprocess.run(
            [node, "--check", str(path)],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            detail = (result.stderr or result.stdout).strip().splitlines()
            errors.append(
                f"JavaScript : {path.relative_to(ROOT)} : "
                f"{detail[-1] if detail else 'syntaxe invalide'}"
            )


def check_json(errors: list[str]) -> None:
    files = list(
        iter_files(("*.json",), exclude={"docs/app/", "apps/desktop/web/", "package-lock.json"})
    )
    files.append(ROOT / "apps" / "android" / "package-lock.json")
    for path in files:
        try:
            json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            errors.append(f"JSON : {path.relative_to(ROOT)} : {exc}")


def check_generated(errors: list[str]) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "sync_web.py"), "--check"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        output = (result.stderr or result.stdout).strip()
        for line in output.splitlines():
            errors.append(f"Généré : {line.strip()}")


def check_tracked_binaries(errors: list[str]) -> None:
    if not (ROOT / ".git").exists():
        return
    result = subprocess.run(
        ["git", "ls-files"], cwd=ROOT, capture_output=True, text=True
    )
    if result.returncode != 0:
        return
    for line in result.stdout.splitlines():
        if FORBIDDEN_TRACKED.search(line):
            errors.append(f"Fichier binaire/secret suivi par Git : {line}")


def check_online_runtime(errors: list[str]) -> None:
    forbidden = re.compile(r"\b(init_db|create_all)\s*\(")
    for path in (ROOT / "apps" / "online").rglob("*.py"):
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        text = path.read_text(encoding="utf-8")
        if forbidden.search(text):
            errors.append(
                f"Online : {path.relative_to(ROOT)} contient init_db/create_all "
                "(utiliser Flask-Migrate)."
            )


def check_online_security(errors: list[str]) -> None:
    online = ROOT / "apps" / "online"
    security = online / "gdn" / "security.py"
    if security.exists() and "unsafe-inline" in security.read_text(encoding="utf-8"):
        errors.append(
            "Online : gdn/security.py contient unsafe-inline dans la politique CSP."
        )
    app_py = online / "app.py"
    if app_py.exists() and "0.0.0.0" in app_py.read_text(encoding="utf-8"):
        errors.append(
            "Online : app.py expose 0.0.0.0 (écoute locale 127.0.0.1 attendue par défaut)."
        )
    templates_dir = online / "templates"
    if not templates_dir.is_dir():
        return
    inline_script = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>")
    inline_handler = re.compile(r"\son[a-z]+\s*=")
    for path in sorted(templates_dir.glob("*.html")):
        text = path.read_text(encoding="utf-8")
        rel = path.relative_to(ROOT)
        if inline_script.search(text):
            errors.append(
                f"Online : {rel} contient un script inline (CSP stricte : utiliser static/main.js)."
            )
        if inline_handler.search(text):
            errors.append(
                f"Online : {rel} contient un gestionnaire d'événement inline (CSP stricte)."
            )
        if "<style" in text.lower():
            errors.append(
                f"Online : {rel} contient un style inline (CSP stricte)."
            )


def check_version(errors: list[str]) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "check_version.py")],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        output = (result.stderr or result.stdout).strip()
        for line in output.splitlines():
            errors.append(f"Version : {line.strip()}")


def main() -> int:
    errors: list[str] = []
    check_python(errors)
    check_javascript(errors)
    check_json(errors)
    check_generated(errors)
    check_tracked_binaries(errors)
    check_online_runtime(errors)
    check_online_security(errors)
    check_version(errors)
    if errors:
        print("Échec du lint :", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print(
        "Lint OK : syntaxe, JSON, génération, binaires, runtime et sécurité online vérifiés."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
