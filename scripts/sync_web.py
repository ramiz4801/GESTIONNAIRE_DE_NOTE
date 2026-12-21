#!/usr/bin/env python3
"""Synchronise les fichiers dérivés du Gestionnaire de Notes.

Source de vérité :
- version.properties (versionName, versionCode, apkSha256)
- apps/offline/ (application PWA, hors sw.js généré)
- docs/index.template.html
- apps/offline/sw.template.js

Fichiers générés (non versionnés, régénérés par ce script) :
- apps/offline/version.json
- apps/offline/sw.js
- docs/index.html
- docs/app/ (copie publiée de la PWA)
- versions de package.json / package-lock.json Android et desktop

Copies locales non versionnées (générées pour les builds) :
- apps/android/android/app/src/main/assets/public/
- apps/desktop/web/

Usage :
  python3 scripts/sync_web.py            # régénère tous les fichiers
  python3 scripts/sync_web.py --check    # vérifie la dérive sans écrire
  python3 scripts/sync_web.py --android  # régénère seulement les assets Android
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OFFLINE = ROOT / "apps" / "offline"
DOCS = ROOT / "docs"
DOCS_APP = DOCS / "app"
ANDROID_PUBLIC = ROOT / "apps" / "android" / "android" / "app" / "src" / "main" / "assets" / "public"
DESKTOP_WEB = ROOT / "apps" / "desktop" / "web"

EXCLUDED_TOP = {"README.md", "DIAGNOSTIC.md", "sw.template.js", "dist", "tests"}


def read_version() -> dict[str, str]:
    values: dict[str, str] = {}
    for raw in (ROOT / "version.properties").read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()
    for required in ("versionName", "versionCode", "apkSha256"):
        if not values.get(required):
            raise SystemExit(f"version.properties : clé {required} manquante")
    int(values["versionCode"])
    return values


def render(path: Path, replacements: dict[str, str]) -> str:
    text = path.read_text(encoding="utf-8")
    for key, value in replacements.items():
        text = text.replace(f"%%{key}%%", value)
    return text


def expected_generated(version: dict[str, str]) -> dict[Path, str]:
    cache_version = f"{version['versionName']}-{version['versionCode']}"
    files: dict[Path, str] = {
        OFFLINE / "version.json": json.dumps(
            {"versionName": version["versionName"], "versionCode": int(version["versionCode"])},
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        OFFLINE / "sw.js": render(OFFLINE / "sw.template.js", {"CACHE_VERSION": cache_version}),
        DOCS / "index.html": render(
            DOCS / "index.template.html",
            {
                "VERSION_NAME": version["versionName"],
                "VERSION_CODE": version["versionCode"],
                "APK_SHA256": version["apkSha256"],
            },
        ),
    }
    for package_path, lock_path in (
        (ROOT / "apps" / "android" / "package.json", ROOT / "apps" / "android" / "package-lock.json"),
        (ROOT / "apps" / "desktop" / "package.json", None),
    ):
        data = json.loads(package_path.read_text(encoding="utf-8"))
        data["version"] = version["versionName"]
        files[package_path] = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        if lock_path and lock_path.exists():
            lock = json.loads(lock_path.read_text(encoding="utf-8"))
            if "version" in lock:
                lock["version"] = version["versionName"]
            if isinstance(lock.get("packages"), dict) and "" in lock["packages"]:
                lock["packages"][""]["version"] = version["versionName"]
            files[lock_path] = json.dumps(lock, ensure_ascii=False, indent=2) + "\n"
    return files


def source_files(generated: dict[Path, str]) -> dict[Path, bytes]:
    """Contenu attendu des fichiers publiés depuis apps/offline (hors outils)."""
    result: dict[Path, bytes] = {}
    for path in sorted(OFFLINE.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(OFFLINE)
        if rel.parts[0] in EXCLUDED_TOP:
            continue
        if any(part == "__pycache__" for part in rel.parts):
            continue
        result[rel] = path.read_bytes()
    for path, content in generated.items():
        if path.parent == OFFLINE:
            result[path.relative_to(OFFLINE)] = content.encode("utf-8")
    return result


def copy_tree(source: dict[Path, bytes], dest: Path) -> None:
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    for rel, content in source.items():
        target = dest / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)


def compare_tree(source: dict[Path, bytes], dest: Path) -> list[str]:
    problems: list[str] = []
    if not dest.is_dir():
        return [f"{dest.relative_to(ROOT)} manquant (lancer scripts/sync_web.py)"]
    expected = set(source)
    actual = {
        path.relative_to(dest)
        for path in dest.rglob("*")
        if path.is_file()
    }
    for rel in sorted(expected - actual):
        problems.append(f"{dest.relative_to(ROOT)}/{rel} manquant")
    for rel in sorted(actual - expected):
        problems.append(f"{dest.relative_to(ROOT)}/{rel} en trop")
    for rel in sorted(expected & actual):
        if source[rel] != (dest / rel).read_bytes():
            problems.append(f"{dest.relative_to(ROOT)}/{rel} désynchronisé avec apps/offline/{rel}")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="vérifie sans modifier les fichiers")
    parser.add_argument("--android", action="store_true", help="régénère uniquement les assets Android")
    args = parser.parse_args()

    version = read_version()
    generated = expected_generated(version)
    sources = source_files(generated)

    if args.android:
        # Les assets Android embarquent les fichiers générés (sw.js, version.json).
        for path, content in generated.items():
            if path.parent == OFFLINE:
                path.write_text(content, encoding="utf-8")
        copy_tree(sources, ANDROID_PUBLIC)
        print(f"Assets Android générés dans {ANDROID_PUBLIC.relative_to(ROOT)}")
        return 0

    if args.check:
        problems: list[str] = []
        for path, expected in generated.items():
            if not path.exists():
                problems.append(f"{path.relative_to(ROOT)} manquant")
            elif path.read_text(encoding="utf-8") != expected:
                problems.append(f"{path.relative_to(ROOT)} désynchronisé (lancer scripts/sync_web.py)")
        problems.extend(compare_tree(sources, DOCS_APP))
        for dest in (ANDROID_PUBLIC, DESKTOP_WEB):
            if dest.exists():
                problems.extend(compare_tree(sources, dest))
        if problems:
            print("Dérive détectée :", file=sys.stderr)
            for problem in problems:
                print(f"  - {problem}", file=sys.stderr)
            return 1
        print("Aucune dérive : fichiers générés et copies synchronisées.")
        return 0

    for path, content in generated.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    copy_tree(sources, DOCS_APP)
    copy_tree(sources, ANDROID_PUBLIC)
    copy_tree(sources, DESKTOP_WEB)
    print(f"Version {version['versionName']} ({version['versionCode']}) synchronisée :")
    print(f"  - {', '.join(str(p.relative_to(ROOT)) for p in generated)}")
    print(f"  - {DOCS_APP.relative_to(ROOT)}")
    print(f"  - {ANDROID_PUBLIC.relative_to(ROOT)}")
    print(f"  - {DESKTOP_WEB.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
