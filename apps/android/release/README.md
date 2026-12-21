# Releases Android

Ce dossier ne contient plus de binaires versionnés (APK/AAB supprimés du suivi Git).
Les fichiers signés sont construits depuis les sources par `.github/workflows/release.yml`
lorsqu’un tag `v*` est poussé, puis attachés à la Release GitHub :

- `Gestionnaire-de-Notes.apk` (APK release signé, lien direct stable) ;
- `Gestionnaire-de-Notes.aab` (AAB signé pour Play Console) ;
- fichiers `.sha256` correspondants.

La version est pilotée exclusivement par `version.properties` à la racine.
Voir `documentation/android-apk.md` et `documentation/play-store.md`.
La clé de signature reste hors dépôt (secrets GitHub Actions ou `~/.cache/gdn-android/`).
