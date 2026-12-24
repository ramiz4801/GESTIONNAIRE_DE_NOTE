#!/usr/bin/env python3
"""Contrôle de version.properties et des garde-fous de publication.

Vérifie :
- versionName au format X.Y.Z, versionCode entier strictement positif ;
- apkSha256 au format 64 hexadécimales et non laissé à la valeur factice 000… ;
- optionnellement, cohérence avec un tag (`--tag vX.Y.Z`) ;
- optionnellement, versionCode strictement croissant par rapport à un ref
  précédent contenant version.properties (`--previous-ref vX.Y.Z`).
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "version.properties"
HEX64 = re.compile(r"^[0-9a-f]{64}$")
VERSION_NAME = re.compile(r"^\d+\.\d+\.\d+$")


def read_properties(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()
    return values


def parse_version_file(path: Path) -> dict[str, str]:
    return read_properties(path.read_text(encoding="utf-8"))


def validate(values: dict[str, str]) -> list[str]:
    errors: list[str] = []
    version_name = values.get("versionName", "")
    version_code = values.get("versionCode", "")
    apk_sha = values.get("apkSha256", "")
    if not VERSION_NAME.fullmatch(version_name):
        errors.append(f"versionName invalide : {version_name!r} (format X.Y.Z attendu).")
    if not version_code.isdigit() or int(version_code) <= 0:
        errors.append(f"versionCode invalide : {version_code!r} (entier > 0 attendu).")
    if not HEX64.fullmatch(apk_sha):
        errors.append("apkSha256 invalide : 64 caractères hexadécimaux minuscules attendus.")
    elif apk_sha == "0" * 64:
        errors.append(
            "apkSha256 laissé à la valeur factice 000… : renseignez l'empreinte "
            "SHA-256 réelle de l'APK avant publication."
        )
    return errors


def previous_properties(ref: str) -> dict[str, str]:
    result = subprocess.run(
        ["git", "show", f"{ref}:version.properties"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"Impossible de lire version.properties à {ref}.")
    return read_properties(result.stdout)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", help="tag attendu (ex. v1.5.4)")
    parser.add_argument("--previous-ref", help="ref/tag précédent pour vérifier la croissance de versionCode")
    args = parser.parse_args()

    values = parse_version_file(VERSION_FILE)
    errors = validate(values)

    version_name = values.get("versionName", "")
    version_code = values.get("versionCode", "")
    if args.tag is not None and args.tag != f"v{version_name}":
        errors.append(f"Le tag {args.tag} ne correspond pas à versionName={version_name}.")

    if args.previous_ref:
        try:
            previous = previous_properties(args.previous_ref)
        except RuntimeError as exc:
            errors.append(str(exc))
        else:
            previous_code = previous.get("versionCode", "")
            if previous_code.isdigit() and version_code.isdigit():
                if int(version_code) <= int(previous_code):
                    errors.append(
                        f"versionCode={version_code} doit être strictement supérieur à "
                        f"{previous_code} ({args.previous_ref})."
                    )
            else:
                errors.append(f"versionCode invalide dans {args.previous_ref}.")

    if errors:
        print("Version invalide :", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print(
        f"Version OK : {version_name} (versionCode={version_code}, empreinte SHA-256 renseignée)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
