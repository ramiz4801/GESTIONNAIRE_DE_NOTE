# Publication Play Store — Gestionnaire de Notes

## Artefacts

Version **1.5.6** (`versionCode` 15), définie dans `version.properties`.

Les binaires ne sont **plus Versionnés dans Git**. Ils sont produits par `.github/workflows/release.yml` à partir des sources `apps/android/` lors de la publication d’un tag `v*` :

| Fichier produit par le workflow | Usage |
| --- | --- |
| `Gestionnaire-de-Notes.aab` (depuis `bundleRelease`) | **Fichier à uploader** dans Play Console (AAB obligatoire). |
| `Gestionnaire-de-Notes.apk` (depuis `assembleRelease`) | APK signé avec la même clé, pour installation directe et tests. |
| `Gestionnaire-de-Notes.apk.sha256` / `.aab.sha256` | Empreintes SHA-256 des artefacts. |

L’AAB est signé avec une **clé d’upload** unique, alias `gdn-upload`. Empreinte SHA-256 du certificat :

```text
4F:94:2D:B5:12:3C:CA:9E:1C:96:5A:AB:6A:88:CF:C2:97:A0:84:5B:31:C8:C2:39:B6:6E:05:7A:BD:D6:B6:9F
```

La clé privée est conservée hors du dépôt (`~/.cache/gdn-android/release-keystore.jks` localement, secrets GitHub Actions en CI). **Ne jamais committer `keystore.properties`, les `.jks` ni les mots de passe.**

## Pré-requis

- Compte Google Play Console et paiement unique de 25 USD.
- Activer **App signing by Google Play** : Google conserve la clé de signature de l’application, la clé locale ne sert qu’à signer les uploads.
- `minSdkVersion = 24` (Android 7.0+) et `targetSdkVersion = 36` (Android 16).

## Procédure de publication

1. **Créer l’application** : Play Console → *Créer une application* → nom `Gestionnaire de Notes`, langue par défaut `français`, catégorie `Éducation`.
2. **Fiche Store** (*Présence en boutique → Fiche de la boutique*) :
   - Titre et descriptions : reprendre `apps/android/store-listing/description.txt`.
   - Icône 512 × 512 : `apps/android/store-listing/icon-512.png`.
   - Image de présentation 1024 × 500 : `apps/android/store-listing/feature-graphic.png`.
   - Captures d’écran : à réaliser depuis un appareil ou un émulateur.
3. **Politique de confidentialité** : publier le contenu de `documentation/privacy-policy.md` sur une URL HTTPS publique et coller cette URL dans le champ *Politique de confidentialité*.
4. **Contenu de l’application** :
   - *Sécurité des données* : aucune donnée collectée ni partagée ; les notes restent sur l’appareil.
   - Publicité : aucune. Achats intégrés : aucun.
   - Classification par âge : questionnaire usuel, public général.
5. **Test interne** : télécharger l’AAB depuis la Release GitHub du tag, l’uploader dans *Tests internes*, ajouter des testeurs et vérifier l’installation, la saisie et les exports.
6. **Production** : créer une version de production depuis le même AAB et diffuser progressivement.

## Mises à jour

1. Incrémenter `versionCode` (toujours) et `versionName` dans `version.properties` uniquement.
2. Pousser un tag `v<versionName>` ; le workflow construit l’AAB et l’APK signés depuis les sources.
3. Uploader le nouvel AAB dans un nouveau test interne, puis en production. Play refuse un `versionCode` égal ou inférieur.

## Limites

- Aucune publication Play Console n’est automatisée : les identifiants Play Console ne sont pas disponibles dans le dépôt.
- Une validation sur appareil réel et les captures d’écran restent nécessaires avant diffusion.
- Relire la politique de confidentialité et adapter l’adresse de contact si nécessaire.
