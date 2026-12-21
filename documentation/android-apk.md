# APK Android — Gestionnaire de Notes

## Téléchargement

- **Page de téléchargement** : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>
- **Lien direct stable** : <https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases/latest/download/Gestionnaire-de-Notes.apk>
- **Version actuelle** : définie par `version.properties` (`versionName=1.5.3`, `versionCode=12`), Android 7.0 (API 24) ou supérieur, environ 3,5 Mo.
- **Aucun APK/AAB n’est versionné dans Git** : le binaire est construit depuis les sources `apps/android/` par le workflow `.github/workflows/release.yml` à chaque tag `v*`.

Empreinte SHA-256 de la version 1.5.3 publiée (reportée dans `version.properties`) :

```text
2e107c00cec78937146f5cb12852ec2806baad4c0d86dad6265f169981870dc6
```

## Nouveautés de la version 1.5.3

- **Sauvegarde et restauration JSON** complètes de la base locale (élèves, classes, matières, notes, réglages) depuis l’onglet *Données*, avec validation du format avant restauration : une sauvegarde invalide ne modifie rien.
- **Matières par classe** : barème `/10` ou `/20`, coefficient, arrondi et prise en compte dans la moyenne propres à chaque matière ; moyenne générale toujours ramenée sur 10.
- **Changement de classe sans perte de notes** : conversion automatique des barèmes et création de la matière manquante dans la classe d’arrivée (opération IndexedDB atomique).
- **Saisie simplifiée de la date de naissance** (`JJ/MM/AAAA`) et noms des élèves de sexe féminin en rouge dans l’export Excel.
- **Application fiabilisée** : logique métier isolée et testée, builds reproductibles pilotés par `version.properties`, tests automatisés et intégration continue.

## Principe

L’APK est un conteneur **Capacitor** qui embarque intégralement la PWA offline (`apps/offline`) dans une WebView Android :

- aucune connexion réseau n’est nécessaire après l’installation ;
- les données sont stockées dans IndexedDB, dans le stockage privé de l’application ;
- l’export Excel et la sauvegarde JSON sont écrits dans le dossier `Téléchargements` d’Android via le plugin natif `GdnFiles` ;
- le Service Worker est désactivé dans l’APK (fichiers déjà embarqués) et reste actif dans la version web.

## Construire localement depuis les sources

Prérequis : JDK 21, Android SDK (API 36), Node.js 22 et le projet Android `apps/android/`.

```bash
# 1. Générer les fichiers dérivés et les assets web embarqués
python3 scripts/sync_web.py --android

# 2. Installer les dépendances Capacitor
cd apps/android
npm ci

# 3. Construire (signature release via keystore.properties local non versionné)
cd android
./gradlew assembleRelease
# APK : app/build/outputs/apk/release/app-release.apk
```

Sans `keystore.properties`, Gradle produit un APK non signé, à ne pas diffuser. La clé privée n’est pas dans le dépôt : elle reste hors dépôt (`~/.cache/gdn-android/` localement ou secrets GitHub Actions).

## Publier une nouvelle version

1. Mettre à jour `version.properties` (`versionName`, `versionCode`, `apkSha256` attendu) — **source unique de version** utilisée par Gradle, le Service Worker, le site et les paquets.
2. Mettre à jour `documentation/android-apk.md` et le cas échéant le changelog.
3. Committer et pousser sur `main` ; vérifier la CI.
4. Créer et pousser un tag correspondant exactement à `versionName` :

   ```bash
   git tag -a v1.5.3 -m "Gestionnaire de Notes 1.5.3"
   git push origin v1.5.3
   ```

5. Le workflow `.github/workflows/release.yml` vérifie la cohérence du tag, génère les assets (`scripts/sync_web.py`), construit `assembleRelease` et `bundleRelease` avec les secrets de signature, renomme l’APK en `Gestionnaire-de-Notes.apk` et attache l’APK, l’AAB et les empreintes SHA-256 à la Release GitHub.

Secrets GitHub Actions requis pour la signature : `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

## Mises à jour et limites

- **Ne pas désinstaller l’application avant une mise à jour** : les données locales seraient perdues.
- Toutes les versions publiées doivent être signées avec la même clé pour permettre la mise à jour sans désinstallation.
- APK destiné à une installation directe (sideload). Pour le **Play Store**, voir `documentation/play-store.md`.
- Pas de mise à jour automatique hors Play Store : les utilisateurs retéléchargent l’APK à chaque version.
