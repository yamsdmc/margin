import type { ChangedFile } from "../backend/git-backend";

const LABEL: Record<ChangedFile["status"], string> = {
  modified: "Modifié", added: "Ajouté", deleted: "Supprimé", renamed: "Renommé", untracked: "Non versionné",
};

export interface FileListActions {
  select(path: string): void;
  toggleStage(file: ChangedFile): void;
  commit(message: string): void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Panneau « Commit » de JetBrains : fichiers modifiés, cases à cocher, message, bouton Commit. */
export class FileList {
  readonly dom = document.createElement("aside");
  private files: ChangedFile[] = [];
  private list: HTMLElement;
  private head: HTMLElement;
  private message: HTMLTextAreaElement;
  private commitBtn: HTMLButtonElement;
  selected: string | null = null;

  constructor(private actions: FileListActions) {
    this.dom.className = "files";
    this.dom.innerHTML = `
      <div class="files-head"></div>
      <ul class="files-list"></ul>
      <div class="commit-box">
        <textarea placeholder="Message de commit" rows="3"></textarea>
        <button class="commit-btn">Commit</button>
      </div>`;
    this.head = this.dom.querySelector(".files-head")!;
    this.list = this.dom.querySelector(".files-list")!;
    this.message = this.dom.querySelector("textarea")!;
    this.commitBtn = this.dom.querySelector(".commit-btn")!;
    this.list.addEventListener("click", (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>(".file");
      if (!li) return;
      const file = this.files.find((f) => f.path === li.dataset.path)!;
      if ((e.target as HTMLElement).classList.contains("check")) this.actions.toggleStage(file);
      else this.select(file.path);
    });
    this.message.addEventListener("input", () => this.updateCommitButton());
    this.message.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) this.commitBtn.click();
    });
    this.commitBtn.addEventListener("click", () => this.actions.commit(this.message.value));
  }

  private lastKey = "";

  setFiles(root: string, files: ChangedFile[]) {
    const key = JSON.stringify([root, files, this.selected]);
    if (key === this.lastKey) return; // rien n'a changé : pas de re-rendu (garde survol et clics)
    this.lastKey = key;
    this.files = files;
    const staged = files.filter((f) => f.staged).length;
    this.head.innerHTML = `Changes <span class="count">${files.length} fichier${files.length > 1 ? "s" : ""}</span>
      <div class="files-repo">${esc(root.split("/").pop() ?? "")}${staged ? ` · ${staged} dans le commit` : ""}</div>`;
    this.list.innerHTML = files.map((f) => {
      const slash = f.path.lastIndexOf("/");
      const check = f.staged && f.unstaged ? "partial" : f.staged ? "on" : "";
      return `<li class="file ${f.status}${f.path === this.selected ? " selected" : ""}" data-path="${esc(f.path)}" title="${LABEL[f.status]}">
        <span class="check ${check}" title="Inclure dans le commit"></span>
        <span class="name">${esc(f.path.slice(slash + 1))}</span><span class="dir">${esc(slash > 0 ? f.path.slice(0, slash) : "")}</span></li>`;
    }).join("");
    if (this.selected && !files.some((f) => f.path === this.selected)) this.selected = null;
    this.updateCommitButton();
  }

  clearMessage() {
    this.message.value = "";
    this.updateCommitButton();
  }

  private updateCommitButton() {
    this.commitBtn.disabled = !this.message.value.trim() || !this.files.some((f) => f.staged);
  }

  select(path: string) {
    this.selected = path;
    this.list.querySelectorAll<HTMLElement>(".file").forEach((li) =>
      li.classList.toggle("selected", li.dataset.path === path),
    );
    this.actions.select(path);
  }

  step(delta: number) {
    if (!this.files.length) return;
    const i = this.files.findIndex((f) => f.path === this.selected);
    this.select(this.files[(i + delta + this.files.length) % this.files.length]!.path);
  }
}
