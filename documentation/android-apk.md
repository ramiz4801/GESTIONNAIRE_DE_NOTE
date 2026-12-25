# APK Android — Gestionnaire de Notes

## Téléchargement

- **Page de téléchargement** : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>
- **Lien direct stable** : <https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases/latest/download/Gestionnaire-de-Notes.apk>
- **Version actuelle** : définie par `version.properties` (`versionName=1.5.6`, `versionCode=15`), Android 7.0 (API 24) ou supérieur, environ 3,5 Mo.
- **Aucun APK/AAB n’est versionné dans Git** : le binaire est construit depuis les sources `apps/android/` par le workflow `.github/workflows/release.yml` à chaque tag `v*`.

Empreinte SHA-256 de la version 1.5.6 publiée (reportée dans `version.properties`) :

```text
b6bc7cb3c670a4f1149a475750ef4efc0e0354e81e952c79a881cd3606b0d868
```

## Nouveautés de la version 1.5.6

- **Lieu de naissance des élèves** : nouveau champ facultatif (100 caractères maximum) à l’ajout, à la modification et dans l’assistant de première configuration, conservé dans IndexedDB (migration non destructive `v4 → v5`) et dans les sauvegardes JSON (anciennes sauvegardes toujours lisibles).
- **Export Excel** : nouvelle colonne **Lieu de Naissance** dans les feuilles `Notes` et `Résultats`, avec largeur adaptative, juste après la date de naissance.
- **Qualité** : validation, sauvegardes, assistant, base IndexedDB, vues, export Excel et parcours E2E mis à jour et testés.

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

1. Mettre à jour `version.properties` (`versionName`, `versionCode`, `apkSha256`) — **source unique de version** utilisée par Gradle, le Service Worker, le site et les paquets. `apkSha256` doit contenir l’empreinte SHA-256 réelle de l’APK (64 hexadécimales, jamais la valeur factice `000…`) : `python3 scripts/check_version.py` le vérifie.
2. Mettre à jour `documentation/android-apk.md` et le cas échéant le changelog.
3. Committer et pousser sur `main` ; vérifier la CI.
4. Créer et pousser un tag correspondant exactement à `versionName` :

   ```bash
   git tag -a v1.5.6 -m "Gestionnaire de Notes 1.5.6"
   git push origin v1.5.6
   ```

5. Le workflow `.github/workflows/release.yml` exécute d’abord un garde-fou qualité (cohérence tag/`versionName`, `versionCode` strictement croissant par rapport au tag précédent, empreinte SHA-256 renseignée, tests offline + online, lint, vérification `versionCode`/empreintes), puis génère les assets (`scripts/sync_web.py`), construit `assembleRelease` et `bundleRelease` avec les secrets de signature, renomme l’APK en `Gestionnaire-de-Notes.apk` et attache l’APK, l’AAB et les empreintes SHA-256 vérifiées à la Release GitHub. Aucune publication n’a lieu si un contrôle échoue.

Secrets GitHub Actions requis pour la signature : `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

## Mises à jour et limites

- **Ne pas désinstaller l’application avant une mise à jour** : les données locales seraient perdues.
- Toutes les versions publiées doivent être signées avec la même clé pour permettre la mise à jour sans désinstallation.
- APK destiné à une installation directe (sideload). Pour le **Play Store**, voir `documentation/play-store.md`.
- Pas de mise à jour automatique hors Play Store : les utilisateurs retéléchargent l’APK à chaque version.
