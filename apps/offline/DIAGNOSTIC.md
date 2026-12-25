# Diagnostic version offline (PWA)

Date : 2026-11-30

## Vérifications effectuées
- Serveur local : `python3 -m http.server 8080` actif.
- HTTP 200 pour : `index.html`, `css/style.css`, `js/app.js`, `js/db.js`, `js/exporters.js`, `sw.js`, `manifest.webmanifest`, `icons/*`.
- Manifeste JSON valide ; icônes PNG 192/512 générées et validées.
- Équilibrage des accolades/parenthèses des fichiers JS OK.
- Tentative de rendu Firefox headless non concluante dans cet environnement (timeout), donc diagnostic principalement statique + HTTP.

## Bugs / risques corrigés
1. **Téléchargements interrompus** : `URL.revokeObjectURL()` était appelé immédiatement après `click()`. Risque d’annulation du téléchargement selon le navigateur. Correction : ajout du `<a>` au DOM, `click()`, `remove()`, puis révocation après 1 s (JSON, CSV, texte, Excel).
2. **Données démo incohérentes** : les matières étaient assignées par position après tri alphabétique (`Français`, `Histoire`, `Maths`), donc les notes n’allaient pas dans la matière attendue. Correction : recherche par nom.
3. **Installabilité PWA** : le manifeste ne contenait qu’une icône SVG. Ajout d’icônes PNG 192×192 et 512×512 pour l’installation sur mobile/Chrome.
4. **404 favicon** : ajout de `favicon.ico` + balises `<link rel="icon">`, puis mise en cache dans le Service Worker.
5. **Cache obsolète** : `CACHE_NAME` passé de `v2` à `v11` au fil des correctifs, afin de forcer le remplacement de l’ancien cache. Le Service Worker n’est plus enregistré dans l’APK (assets déjà embarqués), ce qui évite de servir d’anciennes versions après mise à jour.
6. **Classeur Excel illisible** : l’élément `x:LeftRightPane` utilisé pour le volet figé vertical n’existe pas dans le schéma SpreadsheetML 2003 (le bon nom est `x:LeftColumnRightPane`). Excel rejetait donc le fichier. Correction appliquée. Le BOM UTF-8 placé avant la déclaration XML a aussi été supprimé et l’encodage explicite `encoding="UTF-8"` ajouté.
7. **Classeur toujours illisible après correction XSD** : le format `.xls` (SpreadsheetML 2003) reste fragile selon les versions d’Excel et ne permet pas les couleurs d’onglet RVB. L’export a été réécrit en **`.xlsx` (OOXML)**, généré directement dans le navigateur avec un mini-zip `STORE` et un CRC32, sans dépendance externe.
8. **Erreur JavaScript bloquante** : `xfIndex[d.id] = xfs.length` lisait `xfs` pendant son propre initialisation (zone morte temporaire), ce qui empêchait toute génération. Correction avec un compteur dédié.
9. **Incohérence des moyennes (historique, avant suppression du coefficient)** : les anciennes formules `SUM(...)/B3` ignoraient les coefficients alors que l’interface calculait des moyennes pondérées ; elles avaient été remplacées par `SUMPRODUCT` avec les coefficients stockés en `Configuration!D6:D...`. Depuis le 1er décembre 2026, le coefficient est supprimé : les formules utilisent `SUM/COUNT` sur les matières réellement notées.
10. **Téléchargements dans l’APK Android** : la WebView Capacitor ne gère pas les `<a download>` avec une URL `blob:`. Ajout d’un plugin natif `GdnFiles` qui reçoit le contenu en base64 et l’écrit dans `Téléchargements` (MediaStore sur Android 10+, répertoire externe sur les versions antérieures). `downloadBlob()` détecte Capacitor et utilise ce chemin natif, avec repli sur le navigateur pour la PWA web. L’export Excel utilise ce helper.
11. **Nettoyage** : suppression de variables inutilisées (`byId`, `colName`).
12. **Audit du 30/11/2026 — exports asynchrones** : `downloadBlob()` est désormais `await`/`return` par les quatre exportateurs ; les boutons affichent le succès seulement après writing effectif et affichent « Échec export » en cas d’erreur (plus de faux succès ni de promise rejetée silencieusement).
13. **Audit du 30/11/2026 — moyennes Excel (historique, avant suppression du coefficient)** : le dénominateur de la formule `Moyenne` était la somme des coefficients des matières notées. La feuille `Résultats` porte désormais son nom accentué et indique clairement qu’il s’agit d’un instantané.
14. **Audit du 30/11/2026 — import JSON (historique, depuis retiré de l’offline)** : validation complète (notes 0..20, références, coefficients > 0) avant effacement, puis effacement + insertions dans une seule transaction IndexedDB ; un import invalide ne vide plus la base. Côté online, `/api/import` valide aussi le payload, conserve les identifiants et les horodatages fournis et ne renvoie plus le texte brut des exceptions.
15. **Audit du 30/11/2026 — Android** : refus de permission correctement détecté, arguments de `reject()` corrigés, nom de fichier assaini, ligne MediaStore `IS_PENDING` supprimée en cas d’échec, signature Gradle conditionnée à la présence du keystore (reconstruction propre possible sans secret).

## Alignement avec `Exament_Classement.xlsm`
- Le fichier de référence contient 3 feuilles : `Notes`, `Résultats`, `Configuration`, avec colonnes `N°`, `Noms & Prénoms`, `Date de Naissance`, `Sexe`, matières, `Total`, `Moyenne`, `Rang`, `Observation`.
- L’export Excel offline a été refait pour produire ces 3 feuilles, avec titres fusionnés, avertissement lecture seule, classement par moyenne décroissante et formules `Total`/`Moyenne`.
- **Style repris du modèle** : police Arial 11, en-têtes bleu `#2E75B6`, `Total` bleu foncé `#1F4E79`, `Moyenne` vert `#375623`, `Rang` orange `#C55A11`, bordures fines blanches sur en-têtes et `#B8CCE4` sur les données, remplissages alternés (`#FFFFFF` / `#DEEAF1`), colonnes calculées colorées (`#BDD7EE`/`#A9C4E0`, `#E2EFDA`/`#C6E0B4`, `#FCE4D6`/`#F4B084`), notes d’aide Arial 9 sur fond vert clair.
- Hauteurs de lignes, largeurs de colonnes, volets figés (`D3`, `F7`) et libellés fusionnés reproduits. Les couleurs d’onglet sont désormais fidèles (`#003366`, `#339966`, `#993300`) grâce au format `.xlsx`.
- Les macros VBA du `.xlsm` (`TrierParNom`, `TrierParMoyenne`, `RecalculerRangs`) ne sont pas reproductibles dans une PWA sans backend ; les valeurs et formules sont néanmoins calculées à l’export.
- `bookViews`, `calcPr fullCalcOnLoad="1"` et les trois sélections de volets figés sont ajoutés pour correspondre à la structure produite par Excel/openpyxl.
- Les cellules couvertes par une fusion ne sont plus écrites deux fois, afin d’éviter un chevauchement invalide.

## À noter
- Après mise à jour de la PWA web, faire un **hard refresh** (Ctrl+F5) ou désactiver/réactiver le Service Worker dans DevTools pour charger immédiatement la version `v16`.
- L’ancien fichier `.xls` doit être supprimé des téléchargements : le nouveau fichier s’appelle `classement-notes-....xlsx`.
- Le mode hors ligne reste à valider manuellement dans le navigateur via DevTools > Network > Offline.
- Validation syntaxique du 1er décembre 2026 : `tree-sitter-javascript` sur `app.js`, `db.js`, `exporters.js` et `sw.js` — aucune erreur de parsing.
- Validation XLSX du 1er décembre 2026 : classeurs générés en barème /20 et /10 via Firefox headless, puis relus avec **openpyxl** (`data_only=False` et `True`) : 3 feuilles, formules `SUM`/`COUNT` non pondérées, en-têtes « Moyenne /20 » ou « Moyenne /10 », feuille `Configuration` cohérente, cas vide et cas sans notes valides.
- Validation fonctionnelle du 1er décembre 2026 : test IndexedDB (10 assertions : ajout, conversion /10 ↔ /20, suppressions en cascade, purge) et test UI headless (20 assertions : absence des exports JSON/CSV/Texte, absence du coefficient, bascule de barème, libellés et bornes des champs synchronisés) — tous réussis.

## Refonte UX du 1er décembre 2026
- Accueil refondu en tableau de bord : en-tête, carte de synthèse avec barème, trois statistiques (moyenne de classe, meilleur élève, élève à suivre) et navigation par onglets.
- Hiérarchie visuelle revue : titres, sections, états vides, boutons primaires/secondaires et messages toast homogènes ; palette et espacements cohérents sur tous les écrans.
- Accessibilité : onglets `role="tab"` avec `aria-selected`/`aria-controls`, libellés associés aux champs, contrastes renforcés et respect de `[hidden]`.
- Lisibilité et responsive : tableau à défilement horizontal sur mobile, grilles adaptatives, tailles de police et zones tactiles augmentées.
- Le coefficient global a disparu ; chaque matière porte désormais son propre barème /10 ou /20.

## Calcul de la moyenne /10 et nouveau logo (2 décembre 2026)
- Chaque matière possède un barème (`scale` = 10 ou 20), choisi à la création et modifiable dans la liste des matières.
- Moyenne d’une matière = moyenne simple de ses notes, sur son barème.
- Moyenne générale = **somme des moyennes de matières ÷ somme des coefficients**, avec coefficient 2 pour une matière /20 et 1 pour une matière /10, puis **plafonnement à 10**. Exemple : 15/20 et 8/10 → (15 + 8) / (2 + 1) = 7,67/10.
- Le changement de barème d’une matière convertit ses notes (ex. 15/20 → 7,5/10) dans une transaction IndexedDB.
- Les matières créées avant cette évolution reçoivent automatiquement le barème global précédemment mémorisé (`ensureSubjectScales`).
- Export Excel aligné : en-têtes de matières avec barème, colonne `Moyenne /10`, formule `MIN(10, SOMME(notes)/SOMME(coefficients))` basée sur `ISNUMBER`, feuille `Configuration` listant barème et coefficient par matière.
- Nouveau logo « monogramme GN » (fond teal dégradé, soulignement menthe, coche) décliné en icône PWA 512/192, favicon, icônes Android legacy/ronde/adaptative et écrans de démarrage ; image de présentation Play Store et description mises à jour.

## Build Android (APK portable)
- Projet Capacitor 8.6.3 généré dans `/home/coulibaly/.cache/gdn-android/build/cap` (hors dépôt), avec JDK 21 et Android SDK Platform 36 / Build-Tools 36.0.0.
- `minSdkVersion = 24` (Android 7.0), `targetSdkVersion = 36`, package `com.gdn.notes.offline`, libellé `Gestionnaire de Notes`, `versionCode = 8`, `versionName = 1.4.0`.
- Icônes adaptive et splash régénérées depuis le nouveau logo ; toutes les ressources de la PWA sont embarquées dans `assets/public`.
- Node n'étant pas disponible dans cet environnement, la synchronisation `www` → `android/app/src/main/assets/public` a été faite manuellement avant le build Gradle.
- Plugin natif `GdnFilesPlugin` enregistré dans `MainActivity` : écrit les exports en base64 dans `Téléchargements` (MediaStore sur Android 10+, répertoire externe avant).
- `./gradlew assembleDebug` : **BUILD SUCCESSFUL**.
- APK : `apps/offline/dist/gestionnaire-notes.apk` (4,3 Mo), signature v2 valide (`apksigner verify`), 1 signataire.
- Contrôles APK : `aapt dump badging` conforme, `index.html` et `js/exporters.js` bien présents dans `assets/public`, classe `GdnFilesPlugin` présente dans `classes6.dex`.
- SHA-256 : `1913e6b398b4ea721aff542c46615f03d008fa8022289bc6c28d56f79efbd32b`.
- Mise à jour UX du 1er décembre 2026 : interface modernisée, exports JSON/CSV/Texte retirés, coefficient remplacé par le barème /10 ou /20, cache Service Worker `v12`.
- Retour UX du 3 décembre 2026 : restauration de l’interface précédente (thème teal), suppression des messages explicatifs barème/coefficient et des aides secondaires, cache Service Worker `v13`.
- Page « À propos » du 3 décembre 2026 : photo de profil, nom, titre, ville et email du créateur, sans téléphone ni CV téléchargeable, cache Service Worker `v14`.
- Correction des saisies du 9 décembre 2026 : renommage d’un élève ou d’une matière sans perdre ses notes, modification d’une note existante et suppression d’une note individuelle, avec recalcul immédiat des moyennes ; mêmes fonctions dans l’application web Flask. Cache Service Worker `v15`, version `1.2.3` (`versionCode` 6).
- Organisation par classe et par année scolaire du 9 décembre 2026 : IndexedDB `v2` avec magasins `classes` et `settings`, migration automatique des élèves existants vers la classe « Non affecté » et l’année en cours, six classes par défaut (CP1 à CM2), filtre et navigation par classe, synthèse par classe et pour toute l’école, sélecteur d’année active, création/suppression d’années, champs facultatifs sexe/date de naissance/observations dans la fiche élève et export Excel enrichi (classe, année, portée). Cache Service Worker `v16`, version `1.3.0` (`versionCode` 7).

## Organisation par classe et année scolaire (9 décembre 2026)
- Schéma IndexedDB passé en version 2 : nouveaux magasins `classes` et `settings`, index `class_id`, `school_year` et `class_year` sur `students`.
- Migration sans perte : les élèves créés avant cette version reçoivent la classe `Non affecté` (identifiant 7), l’année scolaire en cours, et les champs `sex`, `birthdate`, `birthplace`, `notes` vides.
- Classes par défaut : CP1, CP2, CE1, CE2, CM1, CM2, plus `Non affecté` pour les données historiques. Ajout, renommage et suppression disponibles ; une classe contenant encore des élèves ne peut pas être supprimée.
- Années scolaires : calcul de septembre à août, sélecteur dans l’en-tête, données d’élèves filtrées par année active, création (`AAAA-AAAA`) et suppression d’une année vide. Les classes et les matières sont communes à toute l’école.
- Interface : barre d’année, pastilles de classes avec effectifs, liste et formulaire d’élève filtrés par classe, tableau de résultats avec colonne Classe, synthèse par classe et pour toute l’école, fiches élèves modifiables avec sexe, date de naissance et observations.
- Calculs : moyennes et rangs recalculés sur la portée sélectionnée (classe ou école) ; le classement d’une classe est local à cette classe. Les coefficients et le plafonnement à 10/10 sont inchangés.
- Performance : index des notes construit une seule fois par calcul (`Map` élève/matière) et statistiques de classe dérivées des statistiques annuelles ; seul l’onglet actif est rendu et la liste des notes est paginée par 100 avec recherche dédiée. Essai de charge : 300 élèves et 3000 notes affichés en environ 1 s (résultats) et 3 s (onglet élèves) dans Firefox headless.
- Export Excel : colonne Classe, date de naissance, sexe et observations renseignés ; titre avec la portée et l’année ; feuille Configuration avec année, portée, nombre d’élèves et de matières. Le nom du fichier inclut la classe et l’année.
- Tests du 9 décembre 2026 : migration d’une base v1 (8 assertions) et parcours UI/IndexedDB dans Firefox headless avec export réel (46 assertions) — classes, filtres, moyennes, rangs, synthèse, édition, suppression de note, renommage de classe, suppression protégée, changement d’année, persistance après rechargement et classeurs Excel école/classe relus par analyse XML. Tous réussis.
- Non testé sur appareil/émulateur dans cet environnement : validation statique (build + analyse de l’APK) uniquement.

## Build Play Store (AAB signé)
- Keystore JKS dédié hors dépôt (`~/.cache/gdn-android/release-keystore.jks`), alias `gdn-upload`, certificat SHA-256 `4F:94:2D:B5:12:3C:CA:9E:1C:96:5A:AB:6A:88:CF:C2:97:A0:84:5B:31:C8:C2:39:B6:6E:05:7A:BD:D6:B6:9F`.
- `signingConfigs.release` ajouté à `app/build.gradle` via `keystore.properties` (hors dépôt), `bundleRelease` et `assembleRelease` signés avec cette clé.
- `android:allowBackup="false"` et schéma Capacitor `https` (`server.androidScheme`) ajoutés pour la conformité Play.
- `WRITE_EXTERNAL_STORAGE` ajouté avec `maxSdkVersion="28"` et demandé à l’exécution par `GdnFilesPlugin` uniquement sur Android 7–9 ; Android 10+ utilise MediaStore sans permission.
- `bundletool validate` : code de sortie `0`. `bundletool build-apks --mode=universal` : APK universel généré puis vérifié avec `apksigner`.
- Artefacts copiés dans `apps/android/release/` avec `checksums.sha256` ; procédure complète dans `documentation/play-store.md` et politique de confidentialité dans `documentation/privacy-policy.md`.
- Éléments de fiche Store générés : icône 512×512 et image de présentation 1024×500 dans `apps/android/store-listing/`. Les captures d’écran restent à prendre sur un appareil.
- Aucune publication réelle effectuée : identifiants Play Console absents. Validation statique uniquement.

- Build 1.3.0 du 9 décembre 2026 : `bundleRelease` et `assembleRelease` réussis avec `versionCode` 7, APK universel regénéré par `bundletool` et signature `gdn-upload` vérifiée (`apksigner`), `aapt dump badging` conforme (`1.3.0`, code 7).
- SHA-256 AAB : `0982ffe47e82a23884d00dee4b5ae6033babb16080dc2fe0f23815f4ab158c95`.
- SHA-256 APK release : `2f8dea9a5158107cc28acb6edccec427ddae680c5d142fb87d79a6dbe240ff14`.
- SHA-256 APK universel : `7613b1364baf56c985d4ce05e2a9382eef79834d014d257a85264549626f7075`.

## Version 1.4.0 (10 décembre 2026)

- **Matières configurables par classe** : catalogue commun à l’école, avec pour chaque classe un nom affiché, un barème `/10` ou `/20`, un coefficient, un arrondi et la prise en compte dans la moyenne.
- La saisie utilise automatiquement le barème de la classe de l’élève ; les moyennes, classements et exports Excel sont alignés sur ces réglages.
- IndexedDB passé en **version 3** avec le magasin `class_subjects` ; migration automatique depuis la version 2 sans perte de données.
- Conversion confirmée des notes lors d’un changement de classe, d’un changement de barème ou d’une réinitialisation.
- Build Android 1.4.0 : `assembleRelease` et `bundleRelease` réussis avec `versionCode` 8, APK universel généré par `bundletool`, signature `gdn-upload` vérifiée (`apksigner`) et `aapt dump badging` conforme (`1.4.0`, code 8).
- Les ressources web embarquées dans l’APK sont identiques à `apps/offline` (fichier `js/subjects.js` inclus) ; le test fonctionnel sur ces ressources (saisie CP1 `/10`, CM2 `/20`, export Excel) est réussi.
- SHA-256 AAB : `a021d6fbb734046d84d366eff2731ea8b9ba90c15d51a5e7e7714aba075a6eac`.
- SHA-256 APK release : `a0c062d27f07eaeaee6d81dca2c94a5c5fa706646cdf135a015904fbb102c7d0`.
- SHA-256 APK universel : `acffd984d4b67e56ad49e8f62382f9c69a711f2fceafafb689c163f718525934`.
- Non testé sur appareil/émulateur dans cet environnement : validation statique et test des ressources embarquées uniquement.

## Version 1.5.0 (en préparation, non publiée)

- **Refonte du modèle** : chaque matière est rattachée à une classe (`subjects.class_id`) et porte son propre nom, barème, coefficient, arrondi et prise en compte dans la moyenne.
- Le catalogue commun et le magasin `class_subjects` ne sont plus utilisés. Le magasin reste présent, vide, uniquement pour permettre la migration depuis la version 1.4.0.
- IndexedDB passé en **version 4**. Migration automatique depuis la version 3 : duplication des matières dans chaque classe où elles étaient suivies, conservation des noms, barèmes, coefficients et arrondis par classe, puis remappage des notes vers la matière de la classe de l'élève.
- Interface **Matières** : création avec choix de la classe, liste filtrée par classe, modification du nom, de la classe (tant que la matière n'a pas de notes), du barème, du coefficient et de l'arrondi.
- **Changement de classe d'un élève** : les notes sont rattachées aux matières de même intitulé dans la classe d'arrivée, converties si le barème diffère, et une matière manquante est créée pour ne perdre aucune note.
- Export Excel : pour toute l'école, les intitulés identiques sont regroupés en une colonne ; le barème et le coefficient sont appliqués par ligne selon la classe de l'élève. La feuille `Configuration` liste les matières de chaque classe.
- Tests réussis : scénario fonctionnel complet (CP1 `/10`, CM2 `/20`, doublon refusé, arrondi, changement de classe, export), export filtré sur une seule classe et migration depuis une base v3 avec conservation des quatre notes.
- Build Android 1.5.0 : `assembleRelease` et `bundleRelease` réussis avec `versionCode` 9 et `versionName` 1.5.0 ; APK universel généré par `bundletool` ; signature `gdn-upload` vérifiée (`apksigner`) et `aapt dump badging` conforme.
- Les ressources web embarquées dans l'APK sont identiques à `apps/offline` et le scénario fonctionnel complet est réussi sur ces ressources.
- SHA-256 AAB : `1b1f5f9761f39f934238ec219991281ec47369ee7b71136b914608acaf9b7c72`.
- SHA-256 APK release : `6339e433aff5399966a910f7b9a0904565b3a37c58fbc9c53272a195d0e865a6`.
- SHA-256 APK universel : `9c9e8751eee09722f6c3f0c3fdca0beee07c418c5e409bdfce941ddcd9d10ef4`.
- Publiée le 11 décembre 2026 : PWA `https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/app/` et release `v1.5.0` avec l'APK universel.
- Non testé sur appareil/émulateur dans cet environnement : validation statique et test des ressources embarquées uniquement.

## Version 1.5.1 (11 décembre 2026)

- **Correction demandée** : dans l'export Excel, le nom des élèves de sexe féminin est affiché en rouge (`FF0000`) dans les feuilles `Notes` et `Résultats` ; les noms masculins restent en noir. La feuille `Configuration` le mentionne.
- Vérification sur les classeurs générés (application locale et ressources embarquées dans l'APK) : `Alice Test` en `FFFF0000`, `Brahim Test` sans couleur.
- Service Worker passé à `gdn-offline-v19` pour que les installations existantes reçoivent la correction. La base reste en version 4.
- Build Android 1.5.1 : `assembleRelease` et `bundleRelease` réussis avec `versionCode` 10 et `versionName` 1.5.1 ; APK universel généré par `bundletool` ; signature `gdn-upload` vérifiée (`apksigner`) et `aapt dump badging` conforme.
- Les ressources web embarquées dans l'APK sont identiques à `apps/offline` et le scénario fonctionnel complet est réussi sur ces ressources.
- SHA-256 AAB : `7c34bb3414a9cf726c9b1d536e1b68ce1e62488a08e1ba508014962c9eb55ea7`.
- SHA-256 APK release : `74b384fb51f69887f9c67c625a2dd1c9e419dfdf7ce800ae0399c62dd23ec1dd`.
- SHA-256 APK universel : `c9858741650b3cbba26693a2b1e96b070f0e8f62a1180b6d1093a053401e5ed9`.
- Publiée le 11 décembre 2026 : PWA `https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/app/` et release `v1.5.1` avec l'APK universel.
- Non testé sur appareil/émulateur dans cet environnement : validation statique et test des ressources embarquées uniquement.

## Version 1.5.2 (21 décembre 2026)

- **Demande de la directrice** : remplacer le sélecteur de date natif, peu pratique pour saisir une année de naissance, par une saisie au clavier comparable à celle du nom.
- **Saisie de la date de naissance** : champ texte avec clavier numérique (`inputmode="numeric"`) au format `JJ/MM/AAAA` dans le formulaire d’ajout et la fiche de modification de l’élève. Insertion automatique des `/` pendant la frappe, acceptation de `1/2/2015`, `01022015`, `01-02-2015` ou d’un collage `2015-02-01`, conversion des chiffres arabes, validation de la date réelle (années bissextiles, mois, jours) et refus des dates futures ou antérieures à 1900. La date reste facultative et stockée en ISO `AAAA-MM-JJ` : aucune migration de base nécessaire.
- **Tests** : 34 vérifications unitaires du formatage, de la conversion ISO et de la validation (dont 29/02/2016, 29/02/2017, année future, limite 1900) réussies, sur les sources et sur le `app.js` embarqué dans l’APK ; contrôle de syntaxe OK ; aucun `<input type="date">` restant.
- Service Worker passé à `gdn-offline-v20` pour que les installations PWA existantes reçoivent la correction. La base reste en version 4.
- Build Android 1.5.2 : `assembleRelease` et `bundleRelease` réussis avec `versionCode` 11 et `versionName` 1.5.2 ; APK universel généré par `bundletool` ; signature `gdn-upload` vérifiée (`apksigner`), `zipalign` et `aapt dump badging` conformes.
- Les ressources web embarquées dans l’APK sont identiques à `docs/app` et au test des ressources embarquées.
- SHA-256 AAB : `35b73318a38b32b90aa39a2a1c6f28ec61796080b826c8018cef1296600e90f1`.
- SHA-256 APK release : `26840bf80b3b9d06d290d3bdcb3d19f67f4f6751385a41acd67ecd28ec3ff582`.
- SHA-256 APK universel : `074b56dda78a8156d48221a7556e1b67a757785754422a422ccdd093cbd65647`.
- Publiée le 21 décembre 2026 : PWA `https://ramiz4801.github.io/GESTIONNAIRE_DE_NOTE/app/` et release `v1.5.2` avec l’APK universel.
- Non testé sur appareil/émulateur dans cet environnement : validation statique et test des ressources embarquées uniquement.


## Version 1.5.4 (22 décembre 2026)

- **Assistant de configuration** : modale en 3 étapes (année/classes, matières par défaut avec barème et coefficient, premier élève facultatif), validation des saisies, piège de focus et fermeture par Échap. Ouverture automatique uniquement si la base est vide et que l’assistant n’a jamais été vu (`localStorage: gdn-setup-complete`), relance manuelle depuis *Données*. Les classes contenant des élèves sont protégées et les matières existantes conservées.
- **Bulletins PDF** : export par élève ou pour la sélection courante (classe, toute l’école), avec moyennes par matière, moyenne générale, rang, appréciation et observations. PDF A4 généré côté client avec police Helvetica intégrée et encodage WinAnsi ; pagination et pieds de page gérés.
- **Diagnostic UI (Firefox headless, 320/390/1440 px)** :
  - Défaut majeur corrigé : débordement horizontal sur mobile (largeur du document à 478 px pour un viewport de 390 px) causé par la largeur minimale des enfants de grille. Correction par `grid-template-columns: minmax(0, 1fr)` sur `.app-shell` et `.tab-panel`, et `min-width: 0` sur les conteneurs (`.tab-panel`, `.card`, `.table-card`, `.list`). Plus aucun débordement horizontal à 320, 390 et 1440 px.
  - Défaut visuel corrigé : l’en-tête collant semi-transparent laissait apparaître le contenu défilé derrière le titre de l’application (texte fantôme). Fond rendu opaque (`#eef4f3`).
  - Vérifications OK : étapes de l’assistant sur mobile et bureau, lignes de matières empilées sur mobile, tableaux larges défilant dans leur carte, aucun contrôle sans nom accessible, aucun ID dupliqué, aucune image sans `alt`.
- **Tests** : `node --test tests/offline/*.test.js` (28 tests, dont `setup.test.js` et `bulletins.test.js`) et `python3 scripts/lint.py` réussis ; export PDF téléchargé depuis l’interface et contrôlé avec `pdfinfo`/`pdftotext`.
- Publication du 22 décembre 2026 : tag et release `v1.5.4` (`versionCode` 13), workflow release réussi, APK/AAB signés et empreintes SHA-256 publiées. SHA-256 APK : `ad146338148de72b9a02f32d22da98f26f6a58ff191416c749670ae70f40bd22` ; SHA-256 AAB : `cb52237841a9521feb38799c0c0b786dc2c320ef643cb09784037e675eab5faf`.
- Version Windows 1.5.4 reconstruite (Electron 45.7.0, ressources web 1.5.4, installateur NSIS et portable) et publiée sur la release `v1.5.4`. SHA-256 installateur : `c4f989c17bf80f9c4af89130168a8ac10cf29a65fe30f5f47694c881144a000d` ; SHA-256 portable : `920da48a66b198ac2fb849d0ca3a8a0a85e3dd15502aa84bb65588d4527acccc`. Non exécuté sur Windows dans cet environnement (validation des contenus et des archives uniquement).

## Version 1.5.5 (25 décembre 2026)

- **Fiabilité hors ligne** : invariants métier centralisés (`domain/validation.js`) appliqués par IndexedDB, application atomique de l’assistant de configuration, reprise au démarrage avec écran d’erreur et nouvel essai si le stockage ne s’ouvre pas, synchronisation automatique entre onglets.
- **Exports et édition** : noms complets lisibles dans les feuilles Excel et l’édition des fiches élèves (largeur de colonne adaptative).
- **Tests** : 45 tests Node hors ligne, 4 parcours E2E Playwright/Chromium (assistant, changement de classe, reprise du stockage, synchronisation multi-onglets), 24 tests Flask online, lint et contrôle de dérive réussis. Workflows CI, Pages et Release réussis sur `main` et le tag.
- **Exploitation online (Lot 4)** : journaux JSON corrélés `X-Request-ID`, limitation des tentatives Basic (`429` + `Retry-After`), sauvegardes SQLite cohérentes avant import et via `flask backup-db`.
- Publication du 25 décembre 2026 : tag et release `v1.5.5` (`versionCode` 14), workflow release réussi, APK/AAB signés publiés. SHA-256 APK : `3f6d3ad7425e1c6758e34c8852ebb5947fb0824366ccb5eaa6eb6f59150916c8` ; SHA-256 AAB : `e2866f957f871de515c2f0b8fcea772eca79fd80636bfa97911934151b6e6a11`.
- Version Windows 1.5.5 reconstruite (Electron 45.7.0, ressources web 1.5.5, installateur NSIS et portable) et publiée sur la release `v1.5.5`. SHA-256 installateur : `d69bfb27786bd0d6b8b4d44b38022273f38a9922dbe467e47b4dd6c7a47d7c83` ; SHA-256 portable : `05eb9a63c6607b0150800d4cc8e3559cdbfaec884ab12e0af5b0d5442eb9a1ea`. Non exécuté sur Windows dans cet environnement (validation des contenus et des archives uniquement).

## Version 1.5.6 (25 décembre 2026)

- **Lieu de naissance des élèves** : champ facultatif (100 caractères max) dans l’ajout, la modification, l’assistant de première configuration et la liste des élèves ; migration IndexedDB `v4 → v5` non destructive et sauvegardes JSON compatibles avec les anciennes versions.
- **Export Excel** : colonne `Lieu de Naissance` ajoutée dans les feuilles `Notes` et `Résultats` (largeur adaptative, volet figé ajusté), sans modification des bulletins PDF.
- **Tests** : 48 tests hors ligne, 4 parcours E2E Playwright, 24 tests online, lint et contrôle de dérive réussis.
- Publication du 25 décembre 2026 : tag et release `v1.5.6` (`versionCode` 15), workflow release réussi, APK/AAB signés publiés. SHA-256 APK publié : `b6bc7cb3c670a4f1149a475750ef4efc0e0354e81e952c79a881cd3606b0d868` ; SHA-256 AAB : `3fd8be4b7fb8e1421e408dde7a8f5c537f06f571202201ea838e5224250bb354`.
- Version Windows 1.5.6 reconstruite (Electron 45.7.0, ressources web 1.5.6, installateur NSIS et portable) et publiée sur la release `v1.5.6` par le workflow `release-desktop.yml`. SHA-256 installateur : `4728f47371902b6e72afa0dba2390d87daefdcb7dab856460b8e698dbe490574` ; SHA-256 portable : `ba0bf2b99ce6de4422ff9edc6866575fd88d16829d79c7395783fd1d31a75b1a`. Non exécuté sur Windows dans cet environnement (validation des contenus et des archives uniquement).
