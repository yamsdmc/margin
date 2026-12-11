import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { getChunks, goToNextChunk, goToPreviousChunk, unifiedMergeView } from "@codemirror/merge";
import type { FileDiffSource } from "../backend/git-backend";
import type { DiffSettings, DiffViewer, ViewerCallbacks } from "./diff-viewer";
import { editorBase } from "./editor-base";
import type { ReviewStore } from "../review/review-store";
import { reviewComments } from "./review/review-extension";

/** Vue unifiée : la version locale, avec les lignes supprimées intercalées (lecture seule). */
export class UnifiedView implements DiffViewer {
  readonly dom = document.createElement("div");
  private view?: EditorView;

  constructor(private settings: DiffSettings, private cb: ViewerCallbacks, private review: ReviewStore) {
    this.dom.className = "diff unified";
  }

  load(src: FileDiffSource) {
    this.dom.innerHTML = `
      <div class="diff-titles"><div class="diff-title">
        <span class="label">${src.baseLabel} → Version locale</span><span class="path">${src.path}</span>
      </div></div>
      <div class="diff-body"><div class="diff-pane"></div></div>`;
    this.view = new EditorView({
      parent: this.dom.querySelector<HTMLElement>(".diff-pane")!,
      state: EditorState.create({
        doc: src.local,
        extensions: [
          ...editorBase(src.path), history(), keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorState.phrases.of({ "$ unchanged lines": "$ lignes inchangées" }),
          EditorState.readOnly.of(!src.localEditable),
          reviewComments({ store: this.review, path: src.path, side: "b" }),
          unifiedMergeView({
            original: src.base,
            gutter: true,
            highlightChanges: true,
            syntaxHighlightDeletions: true,
            mergeControls: src.localEditable ? (type, action) => this.control(type, action) : false,
            collapseUnchanged: this.settings.collapse ? { margin: 3, minSize: 4 } : undefined,
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) this.cb.onLocalChange(u.state.doc.toString());
            if (u.docChanged || u.selectionSet) this.report();
          }),
        ],
      }),
    });
    this.report();
    requestAnimationFrame(() => this.next());
  }

  private control(type: "accept" | "reject", action: (e: MouseEvent) => void): HTMLElement {
    if (type === "accept") return document.createElement("span"); // « accepter » n'a pas de sens ici
    const btn = document.createElement("button");
    btn.className = "unified-revert";
    btn.textContent = "» Annuler";
    btn.title = "Revenir à la version HEAD";
    btn.onmousedown = action;
    return btn;
  }

  private report() {
    if (!this.view) return;
    const chunks = getChunks(this.view.state)?.chunks ?? [];
    const head = this.view.state.selection.main.head;
    const current = chunks.findIndex((c) => head >= c.fromB && head <= Math.max(c.fromB, c.toB));
    this.cb.onChunksChange(chunks.length, current);
  }

  setIndex() {} // pas de staging bloc par bloc dans la vue unifiée

  next() { if (this.view) { goToNextChunk(this.view); this.view.focus(); } }
  prev() { if (this.view) { goToPreviousChunk(this.view); this.view.focus(); } }

  destroy() {
    this.view?.destroy();
    this.dom.remove();
  }
}
