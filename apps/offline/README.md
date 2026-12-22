# Gestionnaire de Notes - Offline (PWA)

Application installable, utilisable **sans réseau** après premier chargement.

## Fonctionnalités
- Stockage local : IndexedDB (classes, années scolaires, élèves, matières rattachées aux classes, notes, réglages).
- Offline : Service Worker + cache des assets (nom de cache versionné automatiquement depuis `version.properties`).
- **Organisation par classe** : CP1 à CM2 par défaut, classes renommables, ajout et suppression possibles. Chaque élève est obligatoirement rattaché à une classe ; la liste, les notes, les statistiques et l’export se filtrent par classe.
- **Années scolaires** : sélecteur d’année active, données d’élèves séparées par année, création et suppression d’années. Les classes sont communes à l’école ; chaque matière est rattachée à une classe.
- **Fiche élève enrichie** : sexe, date de naissance (saisie au clavier au format `JJ/MM/AAAA`, avec insertion automatique des `/` et validation de la date) et observations facultatifs, modifiables sans perdre les notes.
- Tableau de bord moderne : moyenne de l’école ou de la classe filtrée, meilleur élève, élève à suivre, synthèse par classe et classement.
- Page **À propos** : photo, nom, titre, ville, email du créateur et version affichée (lue depuis `version.json`).
- **Matières par classe** : chaque matière appartient à une seule classe et porte son propre nom, son barème (sur 10 ou sur 20), son coefficient et son arrondi. Pour utiliser le même intitulé dans plusieurs classes, on crée une matière distincte dans chaque classe : elle peut ainsi être notée sur 10 en CP1 et sur 20 en CM2. Le barème utilisé à la saisie est celui de la matière de la classe de l’élève.
- **Moyenne générale toujours sur 10** : chaque moyenne de matière est ramenée sur 10, multipliée par son coefficient, puis divisée par la somme des coefficients (plafond 10/10). Une matière hors moyenne est ignorée.
- **Changement de classe** : les notes de l’élève sont rattachées aux matières correspondantes de la nouvelle classe (même intitulé) et converties si le barème diffère (ex. 15/20 devient 7,5/10). Une matière manquante est créée dans la classe d’arrivée pour ne perdre aucune note. L’opération est atomique (transaction IndexedDB multi-magasins).
- **Sauvegarde et restauration JSON** : dans l’onglet *Données*, exporter toute la base locale dans un fichier JSON (élèves, classes, matières, notes, réglages, version) ou restaurer une sauvegarde après validation complète. Le format étend le contrat partagé `shared/schema/data.schema.json` ; une restauration invalide ne modifie rien.
- **Assistant de première configuration** : ouvert automatiquement au premier lancement lorsqu’aucune donnée n’existe, puis relançable depuis l’onglet *Données*. Trois étapes : année scolaire et classes, matières par défaut (barème et coefficient), premier élève (facultatif). Les classes déjà peuplées sont protégées et les matières existantes sont conservées.
- **Bulletins scolaires PDF** : génération par élève ou pour la sélection (classe, toute l’école) depuis l’onglet *Données*. Chaque bulletin A4 imprimable contient les moyennes par matière, la moyenne générale, le rang dans la classe, une appréciation et les observations. Le PDF est produit entièrement côté navigateur, sans dépendance externe (police Helvetica intégrée).
- Export des résultats en **Excel** (`.xlsx`, classeur OOXML généré côté navigateur, compatible Excel/LibreOffice) avec 3 feuilles :
  - `Notes`, `Résultats`, `Configuration` ;
  - mise en forme alignée sur le modèle, noms des élèves de sexe féminin en rouge dans `Notes` et `Résultats`.

## Lancer en local
Le Service Worker nécessite HTTP/HTTPS (pas `file://`). Les fichiers générés (`version.json`, `sw.js`) sont produits par le script de synchronisation :

```bash
python3 scripts/sync_web.py
cd apps/offline
python3 -m http.server 8080
```
Puis ouvrir http://localhost:8080

## Version web publiée (GitHub Pages)
La version web est publiée depuis `docs/` après génération automatique par `.github/workflows/pages.yml`.
Ne modifiez pas `docs/app/` ni `docs/index.html` à la main : modifiez `apps/offline/` et `docs/index.template.html`, puis lancez :

```bash
python3 scripts/sync_web.py
```

## Architecture JavaScript
- `js/domain/` : logique pure (`birthdate.js`, `grades.js`, `school.js`, `setup.js`), testée par `tests/offline/`.
- `js/subjects.js`, `js/exporters.js` : règles des matières et génération XLSX.
- `js/bulletins.js` : calcul des bulletins et génération du PDF (A4, Helvetica intégrée, encodage WinAnsi).
- `js/setup.js` : interface modale de l’assistant de configuration.
- `js/db.js` : IndexedDB et migrations ; opérations multi-magasins atomiques.
- `js/store.js` : état applicatif et abonnements.
- `js/views.js` : rendu HTML des écrans.
- `js/services/` : plateforme, export Excel, sauvegarde/restauration, application de l’assistant, export PDF.
- `js/backup.js` : validation et sérialisation des sauvegardes JSON.
- `js/app.js` : point d’entrée et liaison des événements.

## Android et bureau (hors dépôt pour les binaires)
- Les projets sources sont dans `apps/android/` et `apps/desktop/`.
- Les APK/AAB/installateurs ne sont plus suivis par Git : ils sont construits depuis les sources (workflow de release pour Android, scripts `apps/desktop/scripts/` pour Windows).
- Voir `documentation/android-apk.md`, `documentation/play-store.md` et `documentation/desktop.md`.
- Dans l’APK, l’export Excel et la sauvegarde JSON sont enregistrés dans le dossier `Téléchargements` d’Android grâce au plugin natif `GdnFiles`.
