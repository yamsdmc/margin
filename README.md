# margin

Un terminal natif macOS pour coder avec des agents, avec un **diff git façon
JetBrains** et une **revue ligne par ligne qui se transforme en prompt** pour
l'agent qui tourne dans ton terminal.

> margin est un fork de [cmux](https://github.com/manaflow-ai/cmux) (Manaflow),
> le terminal macOS en Swift/AppKit construit sur
> [libghostty](https://github.com/ghostty-org/ghostty). Ce projet n'est **pas
> affilié** à Manaflow. Tout ce que fait cmux, margin le fait aussi ; ce README
> décrit ce qui est ajouté. La documentation d'origine est dans
> [README.cmux.md](README.cmux.md).

## Ce que margin ajoute à cmux

### Un diff git identique à celui de WebStorm / IntelliJ

- **Vue côte à côte** HEAD | version locale, reliées par des **bandes courbes**
  entre les blocs modifiés, avec **défilement synchronisé** centré.
- **Couleurs JetBrains** (Darcula) : bleu modifié, vert ajouté, gris supprimé,
  différences **mot à mot** dans les lignes modifiées, **barre d'erreurs** à
  droite pour sauter d'un bloc à l'autre.
- **Replier le code inchangé** (« 16 lignes inchangées », clic pour déplier).
- **Ignorer les espaces** : non, en début/fin de ligne, ou tous.
- **Vue unifiée** au choix.
- **Bouton `»`** pour annuler un bloc (revenir à HEAD) ; la version locale est
  éditable et **sauvegardée automatiquement**.
- **Staging bloc par bloc** (case à cocher sur chaque bloc), staging par fichier,
  **message et bouton Commit** dans la liste « Changes ».
- **Rechargement automatique** quand un fichier change sur le disque (par
  exemple modifié par un agent).
- Raccourcis : `F7` / `Shift+F7` (bloc suivant / précédent), `Alt+→` / `Alt+←`
  (fichier suivant / précédent).

### Une revue façon merge request, envoyée à l'agent

- Au survol d'une ligne, un **`+`** apparaît dans la gouttière : clic pour
  commenter la ligne, **glisser pour plusieurs lignes**, des deux côtés (HEAD et
  version locale).
- Les remarques s'accumulent (modifiables, supprimables) et survivent aux
  rechargements.
- **« Envoyer les retours (N) »** met tout en forme en un seul prompt (fichier,
  lignes, extrait de code, remarque ou question) et le **colle dans le terminal**
  d'où le diff a été ouvert (par exemple dans Claude Code), sans valider : tu
  relis, puis Entrée. « Copier » le met dans le presse-papiers.

### Intégré à l'app

- **Bouton `±`** dans la barre d'onglets de chaque panneau : ouvre le diff du
  dépôt de ce terminal, à côté de lui.
- **Bouton `±`** sur la ligne de branche de la carte d'espace de travail, dans
  la barre latérale, et entrée **« Open JetBrains-style Diff »** dans son menu
  clic droit.
- Raccourci **`⌘⌃⇧J`** et entrée dans la **palette de commandes**.
- Commande **`cmux jdiff [dossier]`** depuis le terminal.
- Onglet nommé `Diff · <dépôt>` avec une icône `±`.

## Installation

Il n'y a pas encore de binaire : margin se compile depuis les sources.

### Prérequis

- macOS 14 ou plus récent, sur un Mac Apple Silicon
- Xcode 26 (et son compilateur Metal, téléchargé à part : voir
  [CONTRIBUTING.md](CONTRIBUTING.md#getting-started))
- [Zig](https://ziglang.org/) **0.16** : `brew install zig@0.16`
- [rustup](https://rustup.rs/) : `brew install rustup`
- [Node.js](https://nodejs.org/) 20 ou plus récent (pour le diff web)

### Compiler et lancer

```bash
git clone --recursive https://github.com/yamsdmc/margin.git
cd margin

# Zig 0.16 et rustup dans le PATH (Homebrew ne les lie pas par défaut)
export PATH="$(brew --prefix zig@0.16)/bin:$(brew --prefix rustup)/bin:$PATH"

# 1. Dépendances natives (Ghostty, etc.)
./scripts/setup.sh

# 2. Le visualiseur de diff (page web embarquée dans l'app)
(cd cdiff && npm ci && npm run build:cmux)

# 3. L'app, en build de développement « taggé »
CMUX_DEV_BACKEND_MODE=local ./scripts/reload.sh --tag margin

# 4. Lancer
open "$HOME/Library/Developer/Xcode/DerivedData/cmux-margin/Build/Products/Debug/cmux DEV margin.app"
```

Le build taggé coexiste avec un cmux installé dans `/Applications` sans le
toucher.

### Essayer le diff dans un navigateur (sans compiler l'app)

```bash
cd cdiff
npm ci
CDIFF_REPO=/chemin/vers/un/depot/git npx vite
# puis ouvrir http://127.0.0.1:5179
```

## Utilisation

1. Dans un terminal margin, place-toi dans un dépôt git.
2. Ouvre le diff : bouton **`±`** de la barre d'onglets ou de la carte dans la
   barre latérale, **`⌘⌃⇧J`**, ou `cmux jdiff`.
3. Relis, annule (`»`), stage (cases), commite, ou commente avec **`+`** puis
   **« Envoyer les retours »** à l'agent qui tourne dans ton terminal.

## Organisation du code

| Chemin | Rôle |
| --- | --- |
| `cdiff/` | Le visualiseur de diff : TypeScript, Vite, CodeMirror 6 (`@codemirror/merge`). Compilé en un seul fichier HTML. |
| `Resources/markdown-viewer/cdiff/cdiff.html` | Ce fichier compilé, embarqué dans l'app. |
| `Sources/Panels/CdiffGitBridge.swift` | Pont natif page ↔ git (status, diff, sauvegarde, staging, commit) et envoi du prompt au terminal. |
| `CLI/CMUXCLI+JDiff.swift` | La commande `cmux jdiff`. |
| `Sources/AppDelegate+JDiff.swift` | Ouverture du diff depuis l'app (boutons, raccourci, palette). |
| `cdiff/server/` | Petit serveur git pour le mode navigateur. |

Le reste est le code de cmux, modifié à quelques endroits pour brancher ces
entrées (barre d'onglets, barre latérale, raccourcis, palette).

## Suivre cmux

margin part du commit `9d41fbb0` de `manaflow-ai/cmux` (décembre 2026), sans
son historique. Pour récupérer des changements d'upstream :

```bash
git remote add upstream https://github.com/manaflow-ai/cmux.git
git fetch upstream main
git diff 9d41fbb0 upstream/main   # ce qui a changé depuis le fork
```

## État du projet

Projet personnel, en cours :

- L'app, son bundle et la commande s'appellent encore `cmux` ; le renommage
  viendra plus tard.
- L'interface du diff est en français.
- Les builds de développement peuvent se fermer au démarrage si le premier
  terminal s'arrête : ouvrir un deuxième espace de travail (`⌘N`) contourne le
  problème.
- Pas encore de fusion 3 voies pour les conflits.

## Licence

Comme cmux, margin est sous **GPL-3.0-or-later** : voir [LICENSE](LICENSE).
Les répertoires serveur de cmux listés dans [LICENSE](LICENSE) (`web/`,
`workers/…`, `services/iroh-relay-minter/`, `cmux-tui/relays/cloudflare-do/`)
restent sous **Business Source License 1.1**, inchangés, et ne servent pas à
l'app macOS.

Copyright (c) 2024-present Manaflow, Inc., pour le code de cmux. Les ajouts de
margin sont publiés sous la même licence GPL.
