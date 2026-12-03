# Gestionnaire de Notes - Offline (PWA)

Application installable, utilisable **sans réseau** après premier chargement.

## Fonctionnalités
- Stockage local : IndexedDB (élèves, matières, notes).
- Offline : Service Worker + cache des assets.
- Tableau de bord moderne : moyenne de classe, meilleur élève, élève à suivre.
- Page **À propos** : photo, nom, titre, ville et email du créateur (sans téléphone ni CV).
- Barème de notation **choisi pour chaque matière** : notes sur 10 ou sur 20. Le barème de la matière est rappelé dans les en-têtes et peut être modifié (les notes de la matière sont alors converties automatiquement).
- **Moyenne générale toujours sur 10** : une matière /20 compte coefficient 2, une matière /10 coefficient 1. Calcul : somme des moyennes de matières ÷ somme des coefficients, plafonnée à 10/10. Les moyennes par matière restent la moyenne simple de leurs notes.
- Export des résultats en **Excel** (`.xlsx`, classeur OOXML généré côté navigateur, compatible Excel/LibreOffice) avec 3 feuilles inspirées de `Exament_Classement.xlsm` :
  - `Notes` : `N°`, `Noms & Prénoms`, `Date de Naissance`, `Sexe`, matières avec leur barème, `Total brut`, `Moyenne /10`, `Rang`, `Observation` + notes d’aide
  - `Résultats` : titre fusionné, avertissement lecture seule, en-têtes identiques, élèves classés par moyenne décroissante
  - `Configuration` : moyenne générale sur 10, nombre de matières et barème/coefficient de chaque matière
  - La colonne `Total brut` additionne les moyennes des matières sans conversion ; la colonne `Moyenne /10` applique la règle des coefficients. Les valeurs mises en cache correspondent au recalcul Excel. La feuille `Résultats` est un instantané : réexporter après modification des notes.
  - **Mise en forme alignée sur le modèle** : Arial, en-têtes bleu `#2E75B6` / gris-bleu `#1F4E79` / vert `#375623` / orange `#C55A11`, bordures fines `#B8CCE4`, lignes alternées, titres et avertissements fusionnés, volets figés (`C3`, `E7`) et couleurs d’onglet.

Les exports/imports **JSON**, **CSV** et **Texte** ont été retirés de l’application pour simplifier l’interface et le parcours utilisateur. Seul l’export Excel est conservé.

## Lancer en local
Le Service Worker nécessite HTTP/HTTPS (pas `file://`).

```bash
cd apps/offline
python -m http.server 8080
```
Puis ouvrir http://localhost:8080

## Android (APK portable et Play Store)
- Un APK installable hors ligne est fourni dans `apps/offline/dist/gestionnaire-notes.apk` (voir `docs/android-apk.md`).
- Un AAB signé, prêt à être uploadé dans Play Console, est fourni dans `apps/android/release/gestionnaire-notes-play-store.aab` (voir `docs/play-store.md`).
- Dans l’APK, l’export Excel est enregistré dans le dossier `Téléchargements` d’Android grâce au plugin natif `GdnFiles`.
