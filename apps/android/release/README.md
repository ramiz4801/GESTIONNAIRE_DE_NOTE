# Artefacts Android signés

**Version 1.5.0** (`versionCode` 9) — une matière par classe : nom, barème, coefficient et arrondi propres à chaque matière, même intitulé possible dans plusieurs classes.

| Fichier | Description |
| --- | --- |
| `gestionnaire-notes-play-store.aab` | **À uploader dans Play Console**. Signé avec la clé d’upload `gdn-upload`. |
| `gestionnaire-notes-release.apk` | APK release signé avec la même clé, pour test direct. |
| `gestionnaire-notes-universal.apk` | **APK à diffuser** : universel, signé avec la clé release. Équivalent à ce que Play installera. |
| `checksums.sha256` | Empreintes SHA-256 des artefacts ci-dessus. |

La procédure complète est décrite dans `docs/play-store.md`, la politique de confidentialité dans `docs/privacy-policy.md` et les éléments de fiche store dans `../store-listing/`.

## Diffusion publique

- Page de téléchargement : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>
- Releases : <https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases>
- Publier une version : pousser un tag `v*` ; `.github/workflows/release.yml` attache automatiquement `gestionnaire-notes-universal.apk` à la Release sous le nom stable `Gestionnaire-de-Notes.apk`.
- Ne pas diffuser l’APK debug (`apps/offline/dist/`) : sa signature diffère et empêcherait les mises à jour.

La clé privée d’upload n’est **pas** dans ce dépôt : elle reste dans `~/.cache/gdn-android/release-keystore.jks` (avec les mots de passe dans `~/.cache/gdn-android/play-signing.env`, permissions `600`). Conservez-la précieusement pour les futures mises à jour.
