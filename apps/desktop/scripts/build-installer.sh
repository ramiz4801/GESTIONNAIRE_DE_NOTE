#!/usr/bin/env bash
# Construit l'installateur Windows .exe à partir du dossier portable.
# Nécessite makensis (NSIS 3) : paquet « nsis » ou binaire Linux équivalent.
# Usage :
#   MAKENSIS=/chemin/makensis ./scripts/build-installer.sh

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(python3 -c "import json;print(json.load(open('${ROOT}/package.json'))['version'])")"
WORK="${WORK:-${ROOT}/build}"
STAGE="${WORK}/win-unpacked"
RELEASE="${ROOT}/release"
OUT="${RELEASE}/Gestionnaire-de-Notes-${VERSION}-Setup.exe"
MAKENSIS="${MAKENSIS:-$(command -v makensis || true)}"

if [[ -z "${MAKENSIS}" || ! -x "${MAKENSIS}" ]]; then
  echo "makensis introuvable. Installez NSIS 3 ou définissez MAKENSIS=/chemin/makensis." >&2
  exit 1
fi

if [[ ! -f "${STAGE}/Gestionnaire-de-Notes.exe" ]]; then
  echo "Dossier portable absent : construction préalable…"
  "${ROOT}/scripts/build-portable.sh"
fi

mkdir -p "${RELEASE}"
rm -f "${OUT}"

NSISDIR="${NSISDIR:-$(dirname "$(dirname "${MAKENSIS}")")/share/nsis}"
if [[ ! -d "${NSISDIR}" ]]; then
  NSISDIR=""
fi

echo "Compilation de l'installateur…"
NSISDIR="${NSISDIR}" "${MAKENSIS}" \
  -DAPP_VERSION="${VERSION}" \
  -DSOURCE_DIR="${STAGE}" \
  -DOUTFILE="${OUT}" \
  -DICON="${STAGE}/resources/app/icon.ico" \
  "${ROOT}/installer/gestionnaire-notes.nsi"

echo "Créé : ${OUT}"
ls -lh "${OUT}"
sha256sum "${OUT}" > "${OUT}.sha256"
cat "${OUT}.sha256"
