# Gestionnaire de Notes - Offline (PWA)

Application installable, utilisable **sans réseau** après premier chargement.

## Fonctionnalités
- Stockage local : IndexedDB (classes, années scolaires, élèves, matières, notes, réglages par classe).
- Offline : Service Worker + cache des assets.
- **Organisation par classe** : CP1 à CM2 par défaut, classes renommables, ajout et suppression possibles. Chaque élève est obligatoirement rattaché à une classe ; la liste, les notes, les statistiques et l’export se filtrent par classe.
- **Années scolaires** : sélecteur d’année active, données d’élèves séparées par année, création et suppression d’années. Les classes sont communes à l’école ; les matières du catalogue aussi, avec une configuration propre à chaque classe.
- **Fiche élève enrichie** : sexe, date de naissance et observations facultatifs, modifiables sans perdre les notes.
- Tableau de bord moderne : moyenne de l’école ou de la classe filtrée, meilleur élève, élève à suivre, synthèse par classe et classement.
- Page **À propos** : photo, nom, titre, ville et email du créateur (sans téléphone ni CV).
- **Matières configurables par classe** : chaque classe définit, pour chaque matière, le nom affiché, le barème (sur 10 ou sur 20), le coefficient, l’arrondi de la moyenne et la prise en compte dans la moyenne. Une matière peut ainsi être notée sur 10 en CP1 et sur 20 en CM2. Le barème utilisé à la saisie est celui de la classe de l’élève.
- **Moyenne générale toujours sur 10** : chaque moyenne de matière est ramenée sur 10, multipliée par son coefficient, puis divisée par la somme des coefficients (plafond 10/10). Une matière non suivie ou hors moyenne est ignorée. Les notes restent conservées si une matière est désactivée.
- **Changement de classe** : lorsqu’un élève change de classe et que le barème d’une matière diffère, l’application propose de convertir ses notes vers le nouveau barème (ex. 15/20 devient 7,5/10) avant d’enregistrer.
- Export des résultats en **Excel** (`.xlsx`, classeur OOXML généré côté navigateur, compatible Excel/LibreOffice) avec 3 feuilles inspirées de `Exament_Classement.xlsm` :
  - `Notes` : `N°`, `Noms & Prénoms`, `Classe`, `Date de Naissance`, `Sexe`, matières avec leur barème, `Total brut`, `Moyenne /10`, `Rang`, `Observation` + notes d’aide
  - `Résultats` : titre fusionné avec la classe et l’année, avertissement lecture seule, en-têtes identiques, élèves classés par moyenne décroissante
  - `Configuration` : année active, portée exportée, moyenne générale sur 10, nombre d’élèves et de matières, puis pour chaque classe le barème, le coefficient, l’arrondi et la prise en compte de chaque matière
  - La colonne `Total brut` additionne les moyennes des matières sans conversion ; la colonne `Moyenne /10` applique la règle des coefficients. Les valeurs mises en cache correspondent au recalcul Excel. La feuille `Résultats` est un instantané : réexporter après modification des notes.
  - **Mise en forme alignée sur le modèle** : Arial, en-têtes bleu `#2E75B6` / gris-bleu `#1F4E79` / vert `#375623` / orange `#C55A11`, bordures fines `#B8CCE4`, lignes alternées, titres et avertissements fusionnés, volets figés (`D3`, `F7`) et couleurs d’onglet.

Les exports/imports **JSON**, **CSV** et **Texte** ont été retirés de l’application pour simplifier l’interface et le parcours utilisateur. Seul l’export Excel est conservé.

## Lancer en local
Le Service Worker nécessite HTTP/HTTPS (pas `file://`).

```bash
cd apps/offline
python -m http.server 8080
```
Puis ouvrir http://localhost:8080

## Version web publiée (GitHub Pages)
La nouvelle version est utilisable directement à l’adresse
`https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/app/`.
La copie publiée se trouve dans `docs/app`. Après toute modification de
`apps/offline`, resynchronisez-la avant de pousser :

```bash
rsync -a --delete --exclude dist --exclude README.md --exclude DIAGNOSTIC.md apps/offline/ docs/app/
```

## Android (APK portable et Play Store)
- Un APK installable hors ligne est fourni dans `apps/offline/dist/gestionnaire-notes.apk` (voir `docs/android-apk.md`).
- Un AAB signé, prêt à être uploadé dans Play Console, est fourni dans `apps/android/release/gestionnaire-notes-play-store.aab` (voir `docs/play-store.md`).
- Dans l’APK, l’export Excel est enregistré dans le dossier `Téléchargements` d’Android grâce au plugin natif `GdnFiles`.
