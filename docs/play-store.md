# Publication Play Store — Gestionnaire de Notes

## Artefacts prêts

Version **1.5.2** (`versionCode` 11).

| Fichier | Usage |
| --- | --- |
| `apps/android/release/gestionnaire-notes-play-store.aab` | **Fichier à uploader** dans Play Console (AAB obligatoire). |
| `apps/android/release/gestionnaire-notes-release.apk` | APK signé par la même clé, pour tests en dehors de Play. |
| `apps/android/release/gestionnaire-notes-universal.apk` | APK généré depuis l’AAB par `bundletool` : reproduit ce que Play installera. |
| `apps/android/release/checksums.sha256` | Empreintes SHA-256 de tous les artefacts. |

L’AAB est signé avec une **clé d’upload** unique, alias `gdn-upload`. Empreinte SHA-256 du certificat :

```text
4F:94:2D:B5:12:3C:CA:9E:1C:96:5A:AB:6A:88:CF:C2:97:A0:84:5B:31:C8:C2:39:B6:6E:05:7A:BD:D6:B6:9F
```

La clé privée est conservée hors du dépôt dans `~/.cache/gdn-android/release-keystore.jks` avec les mots de passe dans `~/.cache/gdn-android/play-signing.env` (fichiers en `600`). **Ne pas les committer.** Si la clé d’upload est perdue, il faudra demander sa réinitialisation depuis Play Console.

## Pré-requis

- Compte Google Play Console et paiement unique de 25 USD.
- Activer **App signing by Google Play** (obligatoire pour les nouvelles applications) : Google conserve la clé de signature de l’application, la clé locale ne sert qu’à signer les uploads.
- `minSdkVersion = 24` (Android 7.0+) et `targetSdkVersion = 36` (Android 16) : conformes aux exigences Play en 2026.

## Procédure de publication

1. **Créer l’application** : Play Console → *Créer une application* → nom `Gestionnaire de Notes`, langue par défaut `français`, catégorie `Éducation`.
2. **Fiche Store** (*Présence en boutique → Fiche de la boutique*) :
   - Titre et descriptions : reprendre `apps/android/store-listing/description.txt`.
   - Icône 512 × 512 : `apps/android/store-listing/icon-512.png`.
   - Image de présentation 1024 × 500 : `apps/android/store-listing/feature-graphic.png`.
   - Captures d’écran : à réaliser depuis un appareil ou un émulateur avec l’APK universel ; Play en exige au moins deux pour les téléphones.
3. **Politique de confidentialité** : publier `docs/privacy-policy.md` sur une URL HTTPS publique (par exemple GitHub Pages) et coller cette URL dans le champ *Politique de confidentialité*.
4. **Contenu de l’application** :
   - *Sécurité des données* : déclarer qu’aucune donnée n’est collectée ni partagée ; les notes restent uniquement dans le stockage local de l’appareil.
   - Publicité : aucune. achats intégrés : aucun.
   - Classification par âge : questionnaire usuel, public général.
5. **Test interne** : *Tests → Tests internes* → créer une version → uploader `gestionnaire-notes-play-store.aab` → ajouter des testeurs → diffuser. Vérifier l’installation, la saisie de notes et les exports dans `Téléchargements`.
6. **Production** : une fois le test validé, créer une version de production depuis le même AAB et diffuser (de préférence progressivement).

## Mises à jour

1. Incrémenter `versionCode` (toujours) et `versionName` dans `app/build.gradle` du projet Capacitor.
2. Reconstruire `bundleRelease` avec la **même clé d’upload**.
3. Uploader le nouvel AAB dans un nouveau test interne, puis en production. Play refuse un `versionCode` égal ou inférieur.

## Vérifications effectuées avant dépôt

- `bundletool validate --bundle=...` : code de sortie `0`.
- `bundletool build-apks --mode=universal` puis `apksigner verify` : signature OK.
- `apksigner verify --verbose` sur l’APK release : signature v2 valide, 1 signataire.
- `aapt dump badging` : package `com.gdn.notes.offline`, libellé `Gestionnaire de Notes`, `minSdk 24`, `targetSdk 36`.
- Manifest AAB : `allowBackup="false"`, `INTERNET`, `WRITE_EXTERNAL_STORAGE` limité à `maxSdkVersion="28"`, schéma Capacitor `https`.
- Export natif `GdnFilesPlugin` compilé dans le dex et demandant la permission sur Android 7–9.

## Limites

- Aucune publication n’a été faite depuis cet environnement : les identifiants Play Console ne sont pas disponibles. Les artefacts sont prêts à être uploadés.
- Aucun test sur appareil réel ici : validation statique (build, signature, analyse de l’AAB et de l’APK universel). Les captures d’écran doivent être prises sur un appareil/émulateur.
- Pour une publication, relire la politique de confidentialité et remplacer l’adresse de contact générique.
