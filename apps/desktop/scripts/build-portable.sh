#!/usr/bin/env bash
# Construit une version Windows portable (dossier + .exe) sans Node ni Wine.
# Usage :
#   ELECTRON_ZIP=/chemin/electron-v45.7.0-win32-x64.zip ./scripts/build-portable.sh
# Sans ELECTRON_ZIP, le fichier est téléchargé depuis GitHub.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Garantit que version.json/sw.js et les copies dérivées sont à jour.
python3 "${ROOT}/../../scripts/sync_web.py" >/dev/null
VERSION="$(python3 -c "import json;print(json.load(open('${ROOT}/package.json'))['version'])")"
ELECTRON_VERSION="$(python3 -c "import json;print(json.load(open('${ROOT}/package.json'))['devDependencies']['electron'])")"
WORK="${WORK:-${ROOT}/build}"
STAGE="${WORK}/win-unpacked"
RELEASE="${ROOT}/release"
ZIP="${ELECTRON_ZIP:-${WORK}/electron-v${ELECTRON_VERSION}-win32-x64.zip}"
OUT="${RELEASE}/Gestionnaire-de-Notes-${VERSION}-Windows-x64-portable.zip"

mkdir -p "${WORK}" "${RELEASE}"

if [[ ! -f "${ZIP}" ]]; then
  echo "Téléchargement d'Electron ${ELECTRON_VERSION}…"
  curl -fL --retry 3 -o "${ZIP}" \
    "https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-win32-x64.zip"
fi

echo "Préparation de ${STAGE}…"
rm -rf "${STAGE}"
mkdir -p "${STAGE}"
unzip -q "${ZIP}" -d "${STAGE}"

rm -f "${STAGE}/resources/default_app.asar"
mkdir -p "${STAGE}/resources/app/web"

cp "${ROOT}/package.json" "${ROOT}/main.js" "${ROOT}/preload.js" \
  "${ROOT}/icon.png" "${ROOT}/icon.ico" "${STAGE}/resources/app/"

# Copie de la PWA hors ligne (sans documentation ni builds).
rsync -a --delete \
  --exclude='*.md' --exclude='dist/' --exclude='__*.html' --exclude='sw.template.js' \
  "${ROOT}/../offline/" "${STAGE}/resources/app/web/"

mv "${STAGE}/electron.exe" "${STAGE}/Gestionnaire-de-Notes.exe"

cat > "${STAGE}/LISEZ-MOI.txt" <<EOF
Gestionnaire de Notes ${VERSION} — version Windows portable (64 bits)

1. Décompressez ce dossier où vous voulez (Bureau, Documents, clé USB…).
2. Double-cliquez sur Gestionnaire-de-Notes.exe.
3. Aucune installation ni connexion Internet n'est nécessaire.

Vos données (élèves, classes, notes) sont enregistrées dans :
  %APPDATA%\\Gestionnaire de Notes

Ne supprimez pas ce dossier si vous voulez conserver vos données.
L'export Excel est enregistré dans votre dossier Téléchargements.

Cette version n'est pas signée numériquement : Windows SmartScreen peut
afficher un avertissement au premier lancement. Choisissez « Informations
complémentaires » puis « Exécuter quand même ».
EOF

echo "Compression…"
rm -f "${OUT}"
(cd "${STAGE}" && zip -q -9 -r "${OUT}" .)

echo "Créé : ${OUT}"
ls -lh "${OUT}"
sha256sum "${OUT}" > "${OUT}.sha256"
cat "${OUT}.sha256"
