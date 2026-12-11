import "./styles.css";
import { HttpGitBackend } from "./backend/http-git-backend";
import { CmuxBridgeGitBackend, cmuxConfig } from "./backend/cmux-bridge-git-backend";
import type { FileDiffSource, GitBackend } from "./backend/git-backend";
import type { DiffSettings, DiffViewer, ViewerCallbacks } from "./ui/diff-viewer";
import { FileList } from "./ui/file-list";
import { SplitView } from "./ui/split/split-view";
import { UnifiedView } from "./ui/unified-view";
import { ReviewStore } from "./review/review-store";
import { buildReviewPrompt } from "./review/prompt";

// Dans cmux : pont Swift. Dans le navigateur : serveur Vite.
const config = cmuxConfig();
const backend: GitBackend = config ? new CmuxBridgeGitBackend(config) : new HttpGitBackend();
const app = document.getElementById("app")!;

const SETTINGS_KEY = "cdiff.settings";
const settings: DiffSettings = {
  mode: "split", whitespace: "none", collapse: true, syncScroll: true,
  ...readStoredSettings(),
};

function readStoredSettings(): Partial<DiffSettings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  } catch {
    return {}; // localStorage indisponible (schéma personnalisé dans cmux)
  }
}
// Surcharges par URL (?mode=unified&whitespace=all), utiles pour ouvrir une vue précise depuis cmux.
const params = new URLSearchParams(location.search);
if (params.get("mode") === "split" || params.get("mode") === "unified") settings.mode = params.get("mode") as DiffSettings["mode"];
const ws = params.get("whitespace");
if (ws === "none" || ws === "trim" || ws === "all") settings.whitespace = ws;

app.innerHTML = `
  <div class="toolbar">
    <button data-act="prev" title="Différence précédente (Shift+F7)">↑</button>
    <button data-act="next" title="Différence suivante (F7)">↓</button>
    <span class="sep"></span>
    <button data-act="prev-file" title="Fichier précédent (Alt+←)">←</button>
    <button data-act="next-file" title="Fichier suivant (Alt+→)">→</button>
    <span class="sep"></span>
    <select data-set="mode">
      <option value="split">Côte à côte</option>
      <option value="unified">Unifié</option>
    </select>
    <select data-set="whitespace" title="Espaces (vue côte à côte)">
      <option value="none">Ne pas ignorer les espaces</option>
      <option value="trim">Ignorer les espaces en début/fin</option>
      <option value="all">Ignorer tous les espaces</option>
    </select>
    <label class="toggle"><input type="checkbox" data-set="collapse" /> Replier l'inchangé</label>
    <label class="toggle"><input type="checkbox" data-set="syncScroll" /> Défilement synchronisé</label>
    <span class="grow"></span>
    <span class="review-bar" hidden>
      <button data-act="copy-review" title="Copier le prompt de revue">Copier</button>
      <button data-act="send-review" class="primary" title="Mettre les remarques en forme et les envoyer à l'agent"></button>
    </span>
    <span class="save-state"></span>
    <span class="counter"></span>
  </div>
  <div class="main"><div class="viewer-slot"></div></div>
  <div class="toast" hidden></div>`;

const $ = <T extends HTMLElement>(s: string) => app.querySelector<T>(s)!;
const counter = $(".counter");
const saveState = $(".save-state");
const slot = $(".viewer-slot");
const toast = $(".toast");

function notify(text: string, error = false) {
  toast.textContent = text;
  toast.className = `toast${error ? " error" : ""}`;
  toast.hidden = false;
  setTimeout(() => (toast.hidden = true), 3500);
}

async function guard(action: () => Promise<unknown>) {
  try {
    await action();
  } catch (e) {
    notify((e as Error).message, true);
  }
}

// ----- Revue : remarques sur les lignes, envoyées en un prompt -----

const review = new ReviewStore(`cdiff.review:${config?.repo ?? location.host}`);
let repoName = config?.repo.split("/").pop() ?? "";
const reviewBar = $(".review-bar");

function syncReviewBar() {
  const n = review.sendable().length;
  reviewBar.hidden = n === 0;
  $(".review-bar .primary").textContent = backend.sendPrompt
    ? `Envoyer les retours (${n})` : `Copier les retours (${n})`;
  $<HTMLButtonElement>('[data-act="copy-review"]').hidden = !backend.sendPrompt;
}
review.subscribe(syncReviewBar);

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea"); // presse-papiers asynchrone refusé
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

async function sendReview(copyOnly: boolean) {
  const comments = review.sendable();
  if (!comments.length) return;
  const prompt = buildReviewPrompt(comments, repoName);
  if (!copyOnly && backend.sendPrompt) {
    await backend.sendPrompt(prompt);
    review.clear();
    notify("Prompt collé dans le terminal : relis-le puis Entrée");
  } else {
    await copyText(prompt);
    notify(`Prompt copié (${comments.length} remarque${comments.length > 1 ? "s" : ""})`);
  }
}

// ----- Vue de diff -----

let source: FileDiffSource | null = null;
let viewer: DiffViewer | null = null;
let saveTimer = 0;

const callbacks: ViewerCallbacks = {
  onChunksChange(count, current) {
    const s = count > 1 ? "s" : "";
    counter.textContent = count === 0 ? "Aucune différence"
      : current >= 0 ? `${current + 1} / ${count} différence${s}` : `${count} différence${s}`;
  },
  onLocalChange(content) {
    if (!source) return;
    const path = source.path;
    source.local = content;
    saveState.textContent = "Modifié…";
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => guard(async () => {
      await backend.save(path, content);
      saveState.textContent = "Enregistré";
      await refresh();
    }), 500); // sauvegarde auto, comme JetBrains
  },
  async onStage(content) {
    if (!source) return;
    await backend.stageContent(source.path, content);
    source.index = content;
    await refresh();
  },
};

function mountViewer() {
  viewer?.destroy();
  viewer = null;
  slot.innerHTML = "";
  if (!source) return;
  if (source.binary) {
    slot.innerHTML = `<div class="empty">Fichier binaire : pas de diff texte.</div>`;
    return;
  }
  viewer = settings.mode === "split"
    ? new SplitView(settings, callbacks, review)
    : new UnifiedView(settings, callbacks, review);
  slot.append(viewer.dom);
  viewer.load(source);
}

// ----- Liste des fichiers + commit -----

const files = new FileList({
  select: (path) => guard(async () => {
    saveState.textContent = "";
    source = await backend.diffSource(path);
    mountViewer();
  }),
  toggleStage: (file) => guard(async () => {
    if (file.staged && !file.unstaged) await backend.unstageFile(file.path);
    else await backend.stageFile(file.path);
    await refresh();
    if (source?.path === file.path) {
      source.index = (await backend.diffSource(file.path)).index;
      viewer?.setIndex(source.index);
    }
  }),
  commit: (message) => guard(async () => {
    const sha = await backend.commit(message);
    files.clearMessage();
    notify(`Commit ${sha} créé`);
    files.selected = null;
    await refresh();
  }),
});
app.querySelector(".main")!.prepend(files.dom);

/** Recharge le fichier ouvert s'il a changé sur le disque (ex. modifié par un agent), comme JetBrains. */
async function reloadIfChangedOnDisk() {
  if (!source || saveState.textContent === "Modifié…") return; // une sauvegarde est en attente
  const fresh = await backend.diffSource(source.path);
  if (fresh.local === source.local && fresh.base === source.base) {
    if (fresh.index !== source.index) { source.index = fresh.index; viewer?.setIndex(fresh.index); }
    return;
  }
  source = fresh;
  mountViewer();
}

let refreshing = false;

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    await doRefresh();
  } finally {
    refreshing = false;
  }
}

async function doRefresh() {
  const { root, files: list } = await backend.status();
  repoName = root.split("/").pop() ?? repoName;
  document.title = `Diff · ${repoName}`;
  files.setFiles(root, list);
  if (files.selected) await reloadIfChangedOnDisk();
  if (!files.selected) {
    const wanted = new URLSearchParams(location.search).get("file");
    const first = list.find((f) => f.path === wanted) ?? list[0];
    if (first) files.select(first.path);
    else { source = null; mountViewer(); slot.innerHTML = `<div class="empty">Aucun changement.</div>`; }
  }
}

// ----- Barre d'outils et raccourcis -----

function syncToolbar() {
  $<HTMLSelectElement>('[data-set="mode"]').value = settings.mode;
  const ws = $<HTMLSelectElement>('[data-set="whitespace"]');
  ws.value = settings.whitespace;
  ws.disabled = settings.mode === "unified";
  $<HTMLInputElement>('[data-set="collapse"]').checked = settings.collapse;
  const sync = $<HTMLInputElement>('[data-set="syncScroll"]');
  sync.checked = settings.syncScroll;
  sync.disabled = settings.mode === "unified";
}

app.querySelector(".toolbar")!.addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const key = el.dataset.set as keyof DiffSettings | undefined;
  if (!key) return;
  const value = el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value;
  Object.assign(settings, { [key]: value });
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* indisponible */ }
  syncToolbar();
  mountViewer();
});

app.querySelector(".toolbar")!.addEventListener("click", (e) => {
  const act = (e.target as HTMLElement).closest("[data-act]")?.getAttribute("data-act");
  if (act === "next") viewer?.next();
  if (act === "prev") viewer?.prev();
  if (act === "next-file") files.step(1);
  if (act === "prev-file") files.step(-1);
  if (act === "send-review") void guard(() => sendReview(false));
  if (act === "copy-review") void guard(() => sendReview(true));
});

window.addEventListener("keydown", (e) => {
  if (e.key === "F7") { e.preventDefault(); e.shiftKey ? viewer?.prev() : viewer?.next(); }
  if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); files.step(1); }
  if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); files.step(-1); }
});
window.addEventListener("focus", () => guard(refresh));
// Rafraîchissement auto (fichiers modifiés par un agent, un autre éditeur…), seulement onglet visible.
setInterval(() => {
  if (document.visibilityState === "visible") void guard(refresh);
}, 2000);

syncToolbar();
syncReviewBar();
guard(refresh);
