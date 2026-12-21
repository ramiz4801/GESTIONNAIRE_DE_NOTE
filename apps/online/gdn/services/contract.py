"""Validation du contrat JSON partagé (shared/schema/data.schema.json).

Implémente le sous-ensemble JSON Schema utilisé par le contrat, sans dépendance
externe afin de rester utilisable dans l'environnement hors ligne.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from functools import lru_cache
from pathlib import Path

SCHEMA_PATH = Path(__file__).resolve().parents[4] / "shared" / "schema" / "data.schema.json"

_TYPE_CHECKS = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


@lru_cache(maxsize=1)
def load_schema() -> dict:
    with SCHEMA_PATH.open(encoding="utf-8") as handle:
        return json.load(handle)


def _matches_type(value, expected) -> bool:
    types = expected if isinstance(expected, list) else [expected]
    return any(_TYPE_CHECKS.get(name, lambda _v: True)(value) for name in types)


def _validate(value, schema: dict, path: str, errors: list[str]) -> None:
    if not isinstance(schema, dict):
        return
    if "type" in schema and not _matches_type(value, schema["type"]):
        errors.append(f"{path or '$'} : type {schema['type']} attendu.")
        return
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path or '$'} : valeur attendue {schema['const']!r}.")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path or '$'} : valeur hors liste autorisée.")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path} : doit être ≥ {schema['minimum']}.")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path} : doit être ≤ {schema['maximum']}.")
        if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
            errors.append(f"{path} : doit être > {schema['exclusiveMinimum']}.")
    if isinstance(value, str):
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path} : format invalide.")
        if schema.get("format") == "date-time":
            try:
                datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError:
                errors.append(f"{path} : date-heure ISO attendue.")
    if isinstance(value, dict):
        for required in schema.get("required", []):
            if required not in value:
                errors.append(f"{path or '$'} : champ requis manquant « {required} ».")
        for key, subschema in schema.get("properties", {}).items():
            if key in value:
                child = f"{path}.{key}" if path else key
                _validate(value[key], subschema, child, errors)
    if isinstance(value, list) and isinstance(schema.get("items"), dict):
        for index, item in enumerate(value):
            _validate(item, schema["items"], f"{path}[{index}]", errors)


def validate_contract(payload) -> list[str]:
    """Retourne la liste des erreurs de contrat (vide si valide)."""
    errors: list[str] = []
    _validate(payload, load_schema(), "", errors)
    return errors
