# Politique de confidentialité — Gestionnaire de Notes

Dernière mise à jour : 1er décembre 2026

## En résumé

La présente politique concerne les variantes **hors ligne** du Gestionnaire de Notes (PWA installable et application Android). Celles-ci fonctionnent **entièrement hors ligne** : aucune donnée saisie n’est envoyée à un serveur. La variante web Flask (`apps/online`) est hébergée par son opérateur et n’est pas couverte par ce document.

## Données enregistrées sur l’appareil

L’application enregistre localement, dans le stockage privé fourni par Android (IndexedDB) :

- les noms et prénoms des élèves ;
- les matières et les notes ;
- les réglages de matières par classe : nom affiché, barème (/10 ou /20), coefficient, arrondi et prise en compte dans la moyenne.

Les moyennes et classements sont calculés à chaque affichage et ne sont pas persistés. Ces données ne quittent pas l’appareil. Il n’existe ni compte utilisateur, ni identifiant publicitaire, ni télémétrie, ni service d’analyse.

## Autorisations Android

- `INTERNET` : nécessaire techniquement à la WebView Capacitor pour son schéma local `https://`. L’application n’effectue aucune requête réseau et ne transmet aucune donnée.
- `WRITE_EXTERNAL_STORAGE` (Android 7 à 9 uniquement, limité à `maxSdkVersion="28"`) : sert uniquement à enregistrer l’export Excel (`.xlsx`) dans le dossier `Téléchargements`. Sur Android 10 et supérieur, l’API `MediaStore` est utilisée sans cette autorisation.

## Partage avec des tiers

Aucun partage de données. Aucune publicité, aucun service d’analyse, aucun réseau social, aucun SDK tiers collecteur de données.

## Suppression des données

La désinstallation de l’application supprime son stockage privé et donc toutes les données locales. Les fichiers précédemment exportés restent dans le dossier `Téléchargements` et doivent être supprimés séparément si vous le souhaitez.

## Contact

Adresse de contact à renseigner avant la publication : `<contact@example.com>`.

> Ce document doit être hébergé à une URL HTTPS publique et cette URL doit être indiquée dans la fiche Play Console.
