import { EditorState, Text } from "@codemirror/state";
import { Decoration, EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import type { Chunk } from "@codemirror/merge";
import type { FileDiffSource } from "../../backend/git-backend";
import { buildChunks, compose, kindOf, overlaps, visibleChunks } from "../../diff/chunks";
import type { DiffSettings, DiffViewer, ViewerCallbacks } from "../diff-viewer";
import { editorBase, minimalChange } from "../editor-base";
import { buildDecorations, buildGutter, chunkRange, diffDecorations, diffGutter, setDecorations, setGutter, type Side } from "./decorations";
import { buildCollapse, collapseField, setCollapse } from "./collapse";
import type { ReviewStore } from "../../review/review-store";
import { reviewComments } from "../review/review-extension";

interface Span { top: number; bottom: number } // coordonnées document (px)

function span(view: EditorView, c: Chunk, side: Side): Span {
  const { from, to, end } = chunkRange(c, side);
  const len = view.state.doc.length;
  if (from === to) {
    const line = view.state.doc.lineAt(Math.min(from, len));
    const block = view.lineBlockAt(line.from);
    const y = from > line.from || from > len ? block.bottom : block.top;
    return { top: y, bottom: y };
  }
  return { top: view.lineBlockAt(from).top, bottom: view.lineBlockAt(Math.min(end, len)).bottom };
}

/** Décalage entre le haut du scroller et le haut du document (padding). */
const docOffset = (view: EditorView) =>
  view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop;

/** Interpolation par morceaux entre points d'ancrage (src → dst). */
function mapY(y: number, anchors: [number, number][]): number {
  for (let i = 1; i < anchors.length; i++) {
    const [s0, d0] = anchors[i - 1]!;
    const [s1, d1] = anchors[i]!;
    if (y <= s1) return s1 === s0 ? d1 : d0 + ((y - s0) / (s1 - s0)) * (d1 - d0);
  }
  const [sl, dl] = anchors[anchors.length - 1]!;
  return dl + (y - sl);
}

/** Vue côte à côte façon JetBrains : HEAD | bandes courbes | version locale. */
export class SplitView implements DiffViewer {
  readonly dom: HTMLElement;
  private a!: EditorView;
  private b!: EditorView;
  private raw: readonly Chunk[] = []; // tous les blocs (staging)
  private chunks: readonly Chunk[] = []; // blocs affichés (après filtre des espaces)
  private index: Text = Text.empty;
  private indexChunks: readonly Chunk[] = [];
  private expanded = new Set<string>();
  private svg: SVGSVGElement;
  private controls: HTMLElement;
  private stripe: HTMLElement;
  private divider: HTMLElement;
  private panes: Record<Side, HTMLElement>;
  private titles: Record<Side, HTMLElement>;
  private ignoreScroll: Record<Side, boolean> = { a: false, b: false };
  private frame = 0;
  private current = -1;
  private editable = true;
  private stageable = true;
  private resize = new ResizeObserver(() => this.schedule());

  constructor(private settings: DiffSettings, private cb: ViewerCallbacks, private review: ReviewStore) {
    this.dom = document.createElement("div");
    this.dom.className = "diff";
    this.dom.innerHTML = `
      <div class="diff-titles">
        <div class="diff-title" data-side="a"></div>
        <div class="diff-title-gap"></div>
        <div class="diff-title" data-side="b"></div>
      </div>
      <div class="diff-body">
        <div class="diff-pane" data-side="a"></div>
        <div class="diff-divider"><svg></svg><div class="diff-controls"></div></div>
        <div class="diff-pane" data-side="b"></div>
        <div class="diff-stripe"></div>
      </div>`;
    const q = <T extends Element>(s: string) => this.dom.querySelector(s) as T;
    this.titles = { a: q('.diff-title[data-side="a"]'), b: q('.diff-title[data-side="b"]') };
    this.panes = { a: q('.diff-pane[data-side="a"]'), b: q('.diff-pane[data-side="b"]') };
    this.divider = q(".diff-divider");
    this.svg = q("svg");
    this.controls = q(".diff-controls");
    this.stripe = q(".diff-stripe");
    this.controls.addEventListener("mousedown", (e) => this.onControl(e));
    this.stripe.addEventListener("mousedown", (e) => {
      const i = (e.target as HTMLElement).dataset.i;
      if (i) this.goTo(Number(i));
    });
    this.resize.observe(this.dom);
  }

  load(src: FileDiffSource) {
    this.editable = src.localEditable;
    this.stageable = src.localEditable && src.status !== "untracked";
    this.index = Text.of(src.index.split("\n"));
    this.current = -1;
    const ro = '<span class="ro">lecture seule</span>';
    this.titles.a.innerHTML = `<span class="label">${src.baseLabel}</span><span class="path">${src.path}</span>${ro}`;
    this.titles.b.innerHTML = `<span class="label">Version locale</span><span class="path">${src.path}</span>${src.localEditable ? "" : ro}`;

    // Les encarts de revue changent la hauteur des lignes : redessiner bandes et alignement.
    const geometry = EditorView.updateListener.of((u) => { if (u.geometryChanged) this.schedule(); });
    const base = [...editorBase(src.path), diffDecorations, diffGutter, collapseField, geometry];
    this.a = new EditorView({
      parent: this.panes.a,
      state: EditorState.create({
        doc: src.base,
        extensions: [
          ...base, EditorState.readOnly.of(true),
          reviewComments({ store: this.review, path: src.path, side: "a" }),
        ],
      }),
    });
    this.b = new EditorView({
      parent: this.panes.b,
      state: EditorState.create({
        doc: src.local,
        extensions: [
          ...base, history(), keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorState.readOnly.of(!src.localEditable),
          reviewComments({ store: this.review, path: src.path, side: "b" }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            this.cb.onLocalChange(u.state.doc.toString());
            queueMicrotask(() => this.recompute()); // pas de dispatch pendant une mise à jour
          }),
        ],
      }),
    });
    this.a.scrollDOM.addEventListener("scroll", () => this.onScroll("a"));
    this.b.scrollDOM.addEventListener("scroll", () => this.onScroll("b"));
    this.recompute();
    requestAnimationFrame(() => this.chunks.length && this.goTo(0));
  }

  setIndex(index: string) {
    this.index = Text.of(index.split("\n"));
    this.recompute();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.a?.destroy();
    this.b?.destroy();
    this.dom.remove();
  }

  private recompute() {
    const docA = this.a.state.doc;
    const docB = this.b.state.doc;
    this.raw = buildChunks(docA, docB);
    this.chunks = visibleChunks(docA, docB, this.raw, this.settings.whitespace);
    this.indexChunks = this.stageable ? buildChunks(this.index, docB) : [];
    const docs = { a: docA, b: docB };
    const onExpand = (key: string) => { this.expanded.add(key); this.recompute(); };
    for (const side of ["a", "b"] as const) {
      const view = side === "a" ? this.a : this.b;
      view.dispatch({ effects: [
        setDecorations.of(buildDecorations(docs[side], this.chunks, side)),
        setGutter.of(buildGutter(docs[side], this.chunks, side)),
        setCollapse.of(this.settings.collapse
          ? buildCollapse(docs, this.chunks, side, this.expanded, onExpand)
          : Decoration.none),
      ] });
    }
    if (this.current >= this.chunks.length) this.current = this.chunks.length - 1;
    this.cb.onChunksChange(this.chunks.length, this.current);
    this.schedule();
  }

  private isStaged(c: Chunk): boolean {
    return !this.indexChunks.some((u) => overlaps(c.fromB, c.toB, u.fromB, u.toB));
  }

  // ----- Défilement synchronisé (aligné au centre, comme JetBrains) -----

  private onScroll(side: Side) {
    if (this.ignoreScroll[side]) this.ignoreScroll[side] = false;
    else if (this.settings.syncScroll) this.syncFrom(side);
    this.schedule();
  }

  private syncFrom(side: Side) {
    const other: Side = side === "a" ? "b" : "a";
    const src = side === "a" ? this.a : this.b;
    const dst = side === "a" ? this.b : this.a;
    const anchors: [number, number][] = [[0, 0]];
    for (const c of this.chunks) {
      const from = span(src, c, side);
      const to = span(dst, c, other);
      anchors.push([from.top, to.top], [from.bottom, to.bottom]);
    }
    anchors.push([src.contentHeight, dst.contentHeight]);
    const centerDoc = src.scrollDOM.scrollTop + src.scrollDOM.clientHeight / 2 - docOffset(src);
    const target = mapY(centerDoc, anchors) + docOffset(dst) - dst.scrollDOM.clientHeight / 2;
    const max = dst.scrollDOM.scrollHeight - dst.scrollDOM.clientHeight;
    const next = Math.max(0, Math.min(max, target));
    if (Math.abs(dst.scrollDOM.scrollTop - next) > 0.5) {
      this.ignoreScroll[other] = true;
      dst.scrollDOM.scrollTop = next;
    }
  }

  // ----- Séparateur central : bandes courbes, » et cases de staging -----

  private schedule() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  private draw() {
    if (!this.a || !this.b) return;
    const rect = this.divider.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const offA = this.a.documentTop - rect.top;
    const offB = this.b.documentTop - rect.top;
    const k = w * 0.45; // tension de la courbe
    let paths = "";
    let controls = "";
    this.chunks.forEach((c, i) => {
      const sa = span(this.a, c, "a");
      const sb = span(this.b, c, "b");
      const at = sa.top + offA, ab = sa.bottom + offA;
      const bt = sb.top + offB, bb = sb.bottom + offB;
      if (Math.max(ab, bb) < -20 || Math.min(at, bt) > h + 20) return;
      const kind = kindOf(c);
      const sel = i === this.current ? " current" : "";
      paths += `<path class="band ${kind}${sel}" d="M0 ${at} C${k} ${at} ${w - k} ${bt} ${w} ${bt} L${w} ${bb} C${w - k} ${bb} ${k} ${ab} 0 ${ab} Z"/>`;
      if (this.editable) {
        const title = kind === "inserted" ? "Supprimer l'ajout" : "Revenir à la version HEAD";
        controls += `<button class="revert" data-i="${i}" style="top:${at}px" title="${title}">»</button>`;
      }
      if (this.stageable) {
        const staged = this.isStaged(c);
        controls += `<span class="stage${staged ? " on" : ""}" data-i="${i}" style="top:${bt}px"
          title="${staged ? "Retirer ce bloc du commit" : "Inclure ce bloc dans le commit"}"></span>`;
      }
    });
    this.svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    this.svg.innerHTML = paths;
    this.controls.innerHTML = controls;
    this.drawStripe();
  }

  private drawStripe() {
    const total = Math.max(this.b.contentHeight, 1);
    const h = this.stripe.clientHeight;
    this.stripe.innerHTML = this.chunks.map((c, i) => {
      const s = span(this.b, c, "b");
      const top = (s.top / total) * h;
      const height = Math.max(3, ((s.bottom - s.top) / total) * h);
      return `<div class="mark ${kindOf(c)}" data-i="${i}" style="top:${top}px;height:${height}px"></div>`;
    }).join("");
  }

  private onControl(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (!el) return;
    e.preventDefault();
    const i = Number(el.dataset.i);
    if (el.classList.contains("revert")) this.revert(i);
    if (el.classList.contains("stage")) void this.toggleStage(i);
  }

  // ----- Actions -----

  /** Remplace le bloc local par la version HEAD (la flèche » de JetBrains). */
  revert(i: number) {
    const target = this.chunks[i];
    if (!target || !this.editable) return;
    const docB = this.b.state.doc;
    const next = compose(this.a.state.doc, docB, this.raw, (c) => c !== target);
    this.b.dispatch({ changes: minimalChange(docB.toString(), next), userEvent: "revert" });
  }

  /** Coche/décoche un bloc : l'index devient HEAD + blocs cochés. */
  private async toggleStage(i: number) {
    const target = this.chunks[i];
    if (!target) return;
    const flip = !this.isStaged(target);
    const content = compose(this.a.state.doc, this.b.state.doc, this.raw,
      (c) => (c === target ? flip : this.isStaged(c)));
    await this.cb.onStage(content);
    this.setIndex(content);
  }

  goTo(i: number) {
    const c = this.chunks[i];
    if (!c) return;
    this.current = i;
    const pos = Math.min(c.fromB, this.b.state.doc.length);
    this.b.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
    this.b.focus();
    this.cb.onChunksChange(this.chunks.length, i);
    this.schedule();
  }

  next() { this.goTo(this.current + 1 < this.chunks.length ? this.current + 1 : 0); }
  prev() { this.goTo(this.current > 0 ? this.current - 1 : this.chunks.length - 1); }
}
