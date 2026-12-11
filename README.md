<p align="center">
  <img src="docs/assets/margin-logo.png" alt="margin" width="320">
</p>

# margin

A native macOS terminal for coding with AI agents, with a **JetBrains-style git
diff** and a **line-by-line review that turns into a prompt** for the agent
running in your terminal.

> margin is a fork of [cmux](https://github.com/manaflow-ai/cmux) by Manaflow,
> the Swift/AppKit macOS terminal built on
> [libghostty](https://github.com/ghostty-org/ghostty). This project is **not
> affiliated** with Manaflow. Everything cmux does, margin does too; this README
> covers what margin adds. The original documentation lives in
> [README.cmux.md](README.cmux.md).

## What margin adds to cmux

### A git diff that matches WebStorm / IntelliJ

- **Side-by-side view** of HEAD and the working copy, linked by **curved
  bands** between changed blocks, with centred **synchronised scrolling**.
- **JetBrains colours** (Darcula): blue for changes, green for additions, grey
  for deletions, **word-level** highlights inside changed lines, and an
  **error stripe** on the right to jump between blocks.
- **Collapse unchanged code** ("16 unchanged lines", click to expand).
- **Whitespace modes**: don't ignore, ignore leading/trailing, or ignore all.
- Optional **unified view**.
- **`»` button** to revert a block to HEAD; the working copy is editable and
  **saved automatically**.
- **Per-block staging** (a checkbox on every block), per-file staging, and a
  **commit message box with a Commit button** in the "Changes" list.
- **Automatic reload** when a file changes on disk, for example when an agent
  edits it.
- Shortcuts: `F7` / `Shift+F7` (next / previous block), `Alt+→` / `Alt+←`
  (next / previous file).

### Merge-request-style review, sent to your agent

- Hover a line and a **`+`** appears in the gutter: click to comment on that
  line, or **drag across several lines**. Works on both sides (HEAD and working
  copy).
- Comments pile up (edit or delete them) and survive reloads.
- **"Send review (N)"** formats everything into a single prompt (file, lines,
  code excerpt, then your comment or question) and **pastes it into the
  terminal** the diff was opened from, for example into Claude Code, without
  submitting it: read it over, then press Enter. "Copy" puts it on the
  clipboard instead.

### Built into the app

- A **`±` button** in every pane's tab bar opens the diff of that terminal's
  repository, right next to it.
- A **`±` button** on the branch line of the workspace card in the sidebar,
  plus an **"Open JetBrains-style Diff"** item in its right-click menu.
- **`⌘⌃⇧J`** shortcut and a **command palette** entry.
- A **`cmux jdiff [folder]`** command from the terminal.
- The tab is titled `Diff · <repo>` with a `±` icon.

## Install

There is no prebuilt binary yet: margin builds from source.

### Requirements

- macOS 14 or later on Apple silicon
- Xcode 26, plus its Metal compiler, which is a separate download (see
  [CONTRIBUTING.md](CONTRIBUTING.md#getting-started))
- [Zig](https://ziglang.org/) **0.16**: `brew install zig@0.16`
- [rustup](https://rustup.rs/): `brew install rustup`
- [Node.js](https://nodejs.org/) 20 or later, for the diff viewer

### Build and run

```bash
git clone --recursive https://github.com/yamsdmc/margin.git
cd margin

# Put Zig 0.16 and rustup on the PATH (Homebrew does not link them by default)
export PATH="$(brew --prefix zig@0.16)/bin:$(brew --prefix rustup)/bin:$PATH"

# 1. Native dependencies (Ghostty and friends)
./scripts/setup.sh

# 2. The diff viewer, a web page bundled into the app
(cd cdiff && npm ci && npm run build:cmux)

# 3. The app, as a tagged development build
CMUX_DEV_BACKEND_MODE=local ./scripts/reload.sh --tag dev

# 4. Launch it
open "$HOME/Library/Developer/Xcode/DerivedData/cmux-dev/Build/Products/Debug/cmux DEV dev.app"
```

The app shows up as **margin DEV dev**. A tagged build runs alongside a cmux
installed in `/Applications` without touching it.

### Try the diff in a browser (no app build needed)

```bash
cd cdiff
npm ci
CDIFF_REPO=/path/to/a/git/repo npx vite
# then open http://127.0.0.1:5179
```

## Usage

1. In a margin terminal, `cd` into a git repository.
2. Open the diff: the **`±`** button in the tab bar or on the sidebar card,
   **`⌘⌃⇧J`**, or `cmux jdiff`.
3. Review, revert (`»`), stage (checkboxes), commit, or comment with **`+`**
   and **"Send review"** to the agent running in your terminal.

## Code layout

| Path | Role |
| --- | --- |
| `cdiff/` | The diff viewer: TypeScript, Vite, CodeMirror 6 (`@codemirror/merge`), built into a single HTML file. |
| `Resources/markdown-viewer/cdiff/cdiff.html` | That built file, bundled into the app. |
| `Sources/Panels/CdiffGitBridge.swift` | Native bridge between the page and git (status, diff, save, staging, commit) and prompt delivery to the terminal. |
| `CLI/CMUXCLI+JDiff.swift` | The `cmux jdiff` command. |
| `Sources/AppDelegate+JDiff.swift` | Opening the diff from the app (buttons, shortcut, palette). |
| `cdiff/server/` | A small git server for the browser mode. |
| `docs/assets/` | Logo and icon. |

The rest is cmux, changed in a few places to wire these entry points (tab
bar, sidebar, shortcuts, palette) and to show the margin name and icon.

## Keeping up with cmux

margin starts from `manaflow-ai/cmux` commit `9d41fbb0` (December 2026),
without its history. To pull upstream changes:

```bash
git remote add upstream https://github.com/manaflow-ai/cmux.git
git fetch upstream main
git diff 9d41fbb0 upstream/main   # what changed since the fork
```

## Status

A personal project, in progress:

- margin shows its own name and icon (Dock, menu bar, About, Quit), but inside
  it is still cmux: the `.app` file, bundle identifiers, the `cmux` command,
  `CMUX_*` environment variables and many interface strings.
- Development builds can quit at launch if the first terminal exits: opening a
  second workspace (`⌘N`) works around it.
- No three-way merge for conflicts yet.

## License

Like cmux, margin is licensed under **GPL-3.0-or-later**: see
[LICENSE](LICENSE). The cmux server directories listed in [LICENSE](LICENSE)
(`web/`, `workers/…`, `services/iroh-relay-minter/`,
`cmux-tui/relays/cloudflare-do/`) remain under the **Business Source License
1.1**, unchanged, and are not used by the macOS app.

Copyright (c) 2024-present Manaflow, Inc., for the cmux code. margin's
additions are released under the same GPL license.
