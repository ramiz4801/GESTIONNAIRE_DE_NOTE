# APK Android — Gestionnaire de Notes

## Téléchargement

- **Page de téléchargement** : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>
- **Lien direct stable** : <https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE/releases/latest/download/Gestionnaire-de-Notes.apk>
- **Dernière version** : 1.5.2 (`versionCode` 11), Android 7.0 (API 24) ou supérieur, environ 3,6 Mo.
- **Fichier source dans le dépôt** : `apps/android/release/gestionnaire-notes-universal.apk`.

Empreinte SHA-256 de la version 1.5.2 :

```text
074b56dda78a8156d48221a7556e1b67a757785754422a422ccdd093cbd65647
```

## Nouveautés de la version 1.5.2

- **Saisie simplifiée de la date de naissance** : champ au clavier au format `JJ/MM/AAAA`, avec insertion automatique des `/` et validation de la date (date réelle, années bissextiles, pas de date future). Les formats `1/2/2015`, `01022015` ou un collage `2015-02-01` sont acceptés et normalisés.
- **Noms des élèves de sexe féminin en rouge** dans les feuilles `Notes` et `Résultats` de l’export Excel ; les noms masculins restent en noir.
- **Une matière par classe** : chaque matière est rattachée à une classe et porte son propre nom, son barème sur 10 ou sur 20, son coefficient, son arrondi et sa prise en compte dans la moyenne.
- Le même intitulé peut exister dans plusieurs classes avec des barèmes différents (par exemple « Opérations » sur 10 en CP1 et sur 20 en CM2).
- Changement de classe d’un élève sans perte de notes : les notes rejoignent les matières de même intitulé dans la classe d’arrivée, sont converties si le barème diffère et une matière manquante est créée au besoin.
- Changement de barème d’une matière proposant la conversion de ses notes ; changement de classe refusé lorsque la matière possède déjà des notes.
- Export Excel : intitulés regroupés pour toute l’école, barème et coefficient appliqués selon la classe de chaque élève, feuille `Configuration` listant les matières par classe.
- Migration automatique de la base locale IndexedDB `v3` vers `v4`, sans perte de données.

## Principe

L’APK est un conteneur **Capacitor** qui embarque intégralement la PWA offline (`apps/offline`) dans une WebView Android :

- aucune connexion réseau n’est nécessaire après l’installation ;
- les données sont stockées dans IndexedDB, dans le stockage privé de l’application ;
- le bouton d’export Excel (`.xlsx`) écrit directement dans le dossier `Téléchargements` d’Android via un petit plugin natif `GdnFiles` (permission demandée uniquement sur Android 7–9) ;
- le Service Worker est désactivé dans l’APK (les fichiers sont déjà embarqués, cela évite de servir d’anciennes versions en cache) et reste actif dans la version PWA web (`gdn-offline-v20`) ;
- si l’utilisateur refuse la permission de stockage sur Android 7–9, l’export affiche une erreur explicite au lieu de prétendre que le fichier a été généré.

## Installation sur Android

1. Ouvrir la page de téléchargement sur le téléphone : <https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/>.
2. Appuyer sur « Télécharger l’application ». Sur un dépôt public, aucun compte GitHub n’est nécessaire.
3. Ouvrir le fichier depuis les notifications ou le dossier « Téléchargements ».
4. Android demande d’autoriser l’installation depuis une source inconnue : accepter pour le navigateur utilisé.
5. Si Play Protect affiche un avertissement, choisir « Installer quand même ».
6. Valider l’installation, puis ouvrir **Gestionnaire de Notes** depuis le lanceur d’applications.

Prérequis : Android 7.0 (API 24) ou supérieur.

## Mises à jour

L’APK distribué est l’**APK universel signé avec la clé release** (`gdn-upload`), la même que celle de l’AAB Play Store. Chaque nouvelle version peut donc être installée **par-dessus l’ancienne** : les données locales sont conservées.

- Ne pas distribuer l’APK debug `apps/offline/dist/gestionnaire-notes.apk` : sa signature est différente, Android refuserait la mise à jour et il faudrait désinstaller (ce qui supprime les données).
- Ne pas désinstaller l’application avant une mise à jour.
- La clé privée n’est pas dans le dépôt : elle reste dans `~/.cache/gdn-android/release-keystore.jks`. La perdre empêcherait toute mise à jour des installations existantes.

## Publier une nouvelle version

1. Mettre à jour `versionCode` et `versionName` dans `app/build.gradle`.
2. Reconstruire l’APK/AAB, puis copier l’APK universel dans `apps/android/release/gestionnaire-notes-universal.apk`.
3. Mettre à jour `apps/android/release/checksums.sha256`, `docs/index.html` (version, taille, SHA-256) et ce fichier.
4. Committer et pousser sur `main`.
5. Créer et pousser un tag :

   ```bash
   git tag -a v1.5.2 -m "Gestionnaire de Notes 1.5.2"
   git push origin v1.5.2
   ```

6. Le workflow `.github/workflows/release.yml` crée automatiquement la Release GitHub, renomme l’APK en `Gestionnaire-de-Notes.apk` et joint son empreinte SHA-256.
7. Vérifier la Release et la page de téléchargement.

## Limites

- APK destiné à une installation directe (sideload). Pour le **Play Store**, utiliser l’AAB signé décrit dans `docs/play-store.md` (artefacts dans `apps/android/release/`).
- Pas de mise à jour automatique hors Play Store : les utilisateurs doivent retélécharger l’APK à chaque nouvelle version.
