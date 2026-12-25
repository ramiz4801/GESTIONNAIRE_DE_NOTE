# Gestionnaire de Notes — version bureau (Windows)

Application de bureau qui embarque la PWA hors ligne (`apps/offline`) dans Electron.
Aucune connexion Internet n'est nécessaire : les fichiers sont locaux et les données
sont stockées dans IndexedDB, dans le profil de l'application.

## Fonctionnalités

- les mêmes écrans et calculs que la version hors ligne courante (source `version.properties`, 1.5.6) :
  assistant de configuration, classes, années scolaires, fiches élèves, notes, statistiques,
  bulletins PDF et export Excel ;
- fenêtre native Windows, menus Édition/Affichage, raccourcis copier-coller ;
- export Excel enregistré automatiquement dans le dossier `Téléchargements` ;
- données conservées entre les mises à jour, dans `%APPDATA%\Gestionnaire de Notes` ;
- liens externes ouverts dans le navigateur par défaut.

## Construire les fichiers Windows

Deux méthodes sont disponibles.

### 1. Portatif sans Node (utilisé pour l'artefact fourni)

```bash
cd apps/desktop
ELECTRON_ZIP=/chemin/electron-v45.7.0-win32-x64.zip ./scripts/build-portable.sh
```

Le script télécharge Electron si `ELECTRON_ZIP` n'est pas fourni, assemble le dossier
`build/win-unpacked`, puis produit :

```text
release/Gestionnaire-de-Notes-<version>-Windows-x64-portable.zip
```

L'utilisateur décompresse l'archive et lance `Gestionnaire-de-Notes.exe`.

### 2. Installateur `.exe` avec NSIS

```bash
cd apps/desktop
MAKENSIS=/chemin/makensis NSISDIR=/chemin/nsis/share/nsis ./scripts/build-installer.sh
```

Produit `release/Gestionnaire-de-Notes-<version>-Setup.exe`. L'installation se fait par
utilisateur (aucun droit administrateur), avec raccourcis Bureau et menu Démarrer, et
un désinstalleur. Les données de `%APPDATA%` sont conservées à la désinstallation.

### 3. Version officielle avec electron-builder

Si Node.js est disponible :

```bash
cd apps/desktop
npm install
npm run dist:win
```

`electron-builder` produit un installateur NSIS et un exécutable portable dans
`release/`. Il peut aussi signer les binaires si un certificat est fourni.

## Données et sauvegarde

- Données : `%APPDATA%\Gestionnaire de Notes` (IndexedDB).
- Ne pas supprimer ce dossier lors d'une mise à jour.
- L'export Excel est déposé dans le dossier `Téléchargements` de Windows.
- Une sauvegarde et une restauration JSON complètes sont disponibles dans l'onglet
  Données de l'application ; conserver aussi le dossier de données en cas de mise à jour.

## Limites connues

- Binaire non signé : SmartScreen peut demander une confirmation au premier lancement.
- L'icône du fichier `.exe` reste celle d'Electron ; l'icône de la fenêtre et des
  raccourcis est personnalisée. electron-builder permet de lier l'icône à l'exécutable
  lors d'une build officielle signée.
- Les artefacts Windows peuvent être construits et joints à une Release existante
  depuis l'onglet Actions via le workflow `release-desktop.yml` (`workflow_dispatch`,
  version 1.5.6 publiée sur la Release `v1.5.6`).
