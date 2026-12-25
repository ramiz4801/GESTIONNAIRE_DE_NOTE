# Application de bureau Windows — Gestionnaire de Notes

La version bureau reprend l'application hors ligne 1.5.6 dans une fenêtre native
Windows (Electron). Elle fonctionne sans Internet et conserve les données localement.
Elle inclut l'assistant de configuration, les matières par classe, les bulletins PDF,
l'export Excel et la sauvegarde/restauration JSON. Les binaires ne sont pas versionnés
dans Git : les reconstruire avec les scripts `apps/desktop/scripts/` ou `npm run dist:win`.

## Téléchargement

Les fichiers sont joints à la [Release 1.5.6](https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases/tag/v1.5.6) :

| Fichier | Usage |
| --- | --- |
| `Gestionnaire-de-Notes-1.5.6-Setup.exe` | Installation classique : raccourcis Bureau et menu Démarrer, désinstalleur. |
| `Gestionnaire-de-Notes-1.5.6-Windows-x64-portable.zip` | Version portable : décompresser puis lancer `Gestionnaire-de-Notes.exe`. |

Configuration requise : Windows 10 ou 11 en 64 bits. Les deux fichiers font environ 152 Mo.

### Empreintes SHA-256

```text
4728f47371902b6e72afa0dba2390d87daefdcb7dab856460b8e698dbe490574  Gestionnaire-de-Notes-1.5.6-Setup.exe
ba0bf2b99ce6de4422ff9edc6866575fd88d16829d79c7395783fd1d31a75b1a  Gestionnaire-de-Notes-1.5.6-Windows-x64-portable.zip
```

## Installation

### Installateur

1. Télécharger `Gestionnaire-de-Notes-1.5.6-Setup.exe`.
2. Double-cliquer et suivre l'assistant. L'installation se fait pour l'utilisateur
   courant, sans droit administrateur.
3. L'application se lance depuis le raccourci créé.

### Version portable

1. Télécharger le fichier `.zip`.
2. Le décompresser dans le dossier de votre choix (Bureau, Documents, clé USB…).
3. Double-cliquer sur `Gestionnaire-de-Notes.exe`.

Aucune connexion Internet n'est nécessaire dans les deux cas.

## Données et export

- Les élèves, classes, années, matières et notes sont stockés dans
  `%APPDATA%\Gestionnaire de Notes` (IndexedDB du profil Electron).
- Une mise à jour de l'application conserve ces données. La désinstallation aussi :
  le dossier `%APPDATA%\Gestionnaire de Notes` n'est pas supprimé.
- L'export Excel est enregistré automatiquement dans le dossier `Téléchargements`.
- Pour sauvegarder les données, conserver une copie du dossier
  `%APPDATA%\Gestionnaire de Notes`.

## Avertissement SmartScreen

Les fichiers ne sont pas signés numériquement (aucun certificat de signature de code
n'est disponible). Au premier lancement, Windows SmartScreen peut afficher
« Windows a protégé votre ordinateur ». Cliquer sur **Informations complémentaires**
puis **Exécuter quand même**.

## Construire soi-même

Les instructions complètes sont dans [`apps/desktop/README.md`](../apps/desktop/README.md).
En résumé, depuis `apps/desktop` :

```bash
# Dossier portable + .exe (sans Node)
ELECTRON_ZIP=/chemin/electron-v45.7.0-win32-x64.zip ./scripts/build-portable.sh

# Installateur .exe (NSIS)
MAKENSIS=/chemin/makensis ./scripts/build-installer.sh
```

Les empreintes SHA-256 sont fournies à côté de chaque fichier dans la Release.
