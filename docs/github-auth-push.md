# Connexion GitHub et push du dépôt

Ce guide explique comment s’authentifier auprès de GitHub depuis ce shell, committer les modifications locales puis pousser `main` sur `origin/main`.

## Contexte

- **Dépôt local** : `/home/coulibaly/GESTIONNAIRE_DE_NOTE`
- **Remote** : `origin = https://github.com/ramiz4801/GESTIONNAIRE_DE_NOTE.git` (HTTPS)
- **Branche** : `main` locale au même niveau que `origin/main`, avec des modifications non commitées et des fichiers non suivis dans l’arbre de travail
- **Outils** : `git` et `gh` (GitHub CLI) installés

### Erreur rencontrée lors du push

```text
fatal: could not read Username for 'https://github.com': Aucun périphérique ou adresse
```

**Cause** : le remote utilise HTTPS. Git a besoin d’identifiants (token) pour pousser, mais aucun gestionnaire d’identifiants n’est configuré dans ce shell. `gh auth login` permet de s’authentifier et de configurer Git pour réutiliser cette authentification.

---

## Étape 1 — Se connecter avec GitHub CLI

Lancer dans un terminal interactif :

```bash
gh auth login
```

Répondre aux questions avec les choix recommandés :

| Question | Choix recommandé | Explication |
|---|---|---|
| Where do you use GitHub? | `GitHub.com` | Le dépôt est hébergé sur github.com. |
| What is your preferred protocol for Git operations on this host? | `HTTPS` | Correspond au remote actuel (`https://...`). |
| Authenticate Git with your GitHub credentials? | `Yes` | Permet à `gh` de configurer Git pour réutiliser l’authentification. |
| How would you like to authenticate GitHub CLI? | `Login with a web browser` | Simple, pas de token à créer manuellement. |

### Déroulé « Login with a web browser »

1. `gh` affiche un **code à usage unique** (ex. `ABCD-1234`) et l’URL `https://github.com/login/device`.
2. Appuyer sur Entrée, ou ouvrir l’URL manuellement dans un navigateur.
3. Se connecter à GitHub si nécessaire, saisir/valider le code.
4. Autoriser **GitHub CLI** à accéder au compte.
5. Revenir au terminal : `gh` confirme la connexion.

> **Alternative** : `Paste an authentication token` — utile si aucun navigateur n’est accessible. Créer un Personal Access Token (PAT) sur GitHub avec les scopes nécessaires (au minimum `repo`), puis le coller dans le terminal.

---

## Étape 2 — Vérifier la connexion

```bash
gh auth status
```

Résultat attendu (exemple) :

```text
github.com
  ✓ Logged in to github.com account <votre-compte>
  - Active account: true
  - Git operations protocol: https
  - Token: ghp_************************************
```

Vérifier que le compte affiché a bien les droits d’écriture sur `ramiz4801/GESTIONNAIRE_DE_NOTE`.

---

## Étape 3 — Configurer Git pour utiliser `gh`

```bash
gh auth setup-git
```

Cette commande configure Git pour utiliser `gh` comme *credential helper* pour `https://github.com`. Lors d’un `git push/pull/fetch`, Git délègue l’authentification à `gh`, qui fournit le token.

> Si vous avez répondu `Yes` à « Authenticate Git with your GitHub credentials? » à l’étape 1, cette configuration peut déjà être en place. Relancer la commande est sans risque.

---

## Étape 4 — Committer puis pousser

```bash
cd /home/coulibaly/GESTIONNAIRE_DE_NOTE
git add -A
git commit -m "fix: correction des bugs détectés lors de l'audit"
git push origin main
```

Résultat attendu : les modifications locales sont commitées puis `origin/main` est mis à jour.

Vérification :

```bash
git status -sb
# Attendu : ## main...origin/main
```

---

## Dépannage

- **Le navigateur ne s’ouvre pas** : copier l’URL affichée par `gh` et l’ouvrir manuellement, puis saisir le code à usage unique.
- **Mauvais compte connecté** : `gh auth logout` puis `gh auth login` avec le bon compte.
- **Permission refusée au push** : confirmer que le compte actif (`gh auth status`) a les droits d’écriture sur le dépôt. Si vous n’avez pas les droits, forker le dépôt, puis changer le remote :
  ```bash
  git remote set-url origin https://github.com/<votre-compte>/GESTIONNAIRE_DE_NOTE.git
  git push -u origin main
  ```
- **Préférence pour SSH** : générer une clé SSH, l’ajouter à GitHub, puis changer le remote :
  ```bash
  git remote set-url origin git@github.com:ramiz4801/GESTIONNAIRE_DE_NOTE.git
  ```
  Plus de configuration, non nécessaire si HTTPS fonctionne.
- **Authentification à deux facteurs (2FA)** : prise en charge par le flux navigateur. Avec un PAT, le token remplace le mot de passe.
