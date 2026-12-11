import { StateEffect, StateField, type Extension, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, GutterMarker, ViewPlugin, WidgetType, gutter } from "@codemirror/view";
import type { ReviewComment, ReviewSide, ReviewStore } from "../../review/review-store";

interface Ctx { store: ReviewStore; path: string; side: ReviewSide }
interface Range { from: number; to: number }

const setComments = StateEffect.define<ReviewComment[]>();
const setHover = StateEffect.define<number | null>();
const setDrag = StateEffect.define<Range | null>();

/** Encart à focaliser au prochain rendu (nouvelle remarque ou « Modifier »). */
let focusId: string | null = null;

const clampLine = (doc: Text, n: number) => Math.min(Math.max(1, n), doc.lines);

/** Ligne (1-based) sous l'ordonnée écran `y`, ou null hors du document. */
function lineAtY(view: EditorView, y: number): number | null {
  const h = y - view.documentTop;
  if (h < 0 || h > view.contentHeight) return null;
  return view.state.doc.lineAt(view.lineBlockAtHeight(h).from).number;
}

const rangeLabel = (c: Range) => (c.from === c.to ? `Ligne ${c.from}` : `Lignes ${c.from}–${c.to}`);

function button(label: string, cls: string, onClick: () => void) {
  const b = document.createElement("button");
  b.className = cls;
  b.textContent = label;
  b.addEventListener("click", (e) => { e.preventDefault(); onClick(); });
  return b;
}

class CommentWidget extends WidgetType {
  constructor(readonly c: ReviewComment, readonly ctx: Ctx) { super(); }

  eq(o: CommentWidget) {
    const a = this.c, b = o.c;
    // En édition, le texte change sans redessin : ne pas recréer le textarea (focus, curseur).
    return a.id === b.id && a.editing === b.editing && a.from === b.from && a.to === b.to
      && (a.editing || a.text === b.text);
  }

  get estimatedHeight() { return this.c.editing ? 118 : 52; }

  ignoreEvent() { return true; } // CodeMirror laisse l'encart gérer clavier et souris

  toDOM() {
    const { c, ctx: { store } } = this;
    const box = document.createElement("div");
    box.className = `review-box${c.editing ? " editing" : ""}`;
    const head = document.createElement("div");
    head.className = "review-head";
    head.textContent = `💬 ${rangeLabel(c)}${c.side === "a" ? " · HEAD" : ""}`;
    box.append(head);

    if (c.editing) {
      const ta = document.createElement("textarea");
      ta.rows = 3;
      ta.value = c.text;
      ta.placeholder = "Remarque ou question pour l'agent…  (⌘↩ pour ajouter, Échap pour annuler)";
      const save = () => {
        const text = ta.value.trim();
        if (!text) return cancel();
        store.update(c.id, { text, editing: false, isNew: false, prevText: undefined });
      };
      const cancel = () => {
        if (c.isNew) store.remove(c.id);
        else store.update(c.id, { editing: false, text: c.prevText ?? c.text, prevText: undefined });
      };
      ta.addEventListener("input", () => store.update(c.id, { text: ta.value }, true));
      ta.addEventListener("keydown", (e) => {
        e.stopPropagation(); // pas de F7 / Alt+→ de la page pendant la frappe
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); save(); }
        if (e.key === "Escape") { e.preventDefault(); cancel(); }
      });
      const actions = document.createElement("div");
      actions.className = "review-actions";
      actions.append(button("Ajouter", "primary", save), button("Annuler", "", cancel));
      box.append(ta, actions);
      if (focusId === c.id) {
        focusId = null;
        requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
      }
    } else {
      const tools = document.createElement("span");
      tools.className = "review-tools";
      tools.append(
        button("Modifier", "", () => { focusId = c.id; store.update(c.id, { editing: true, prevText: c.text }); }),
        button("Supprimer", "", () => store.remove(c.id)),
      );
      head.append(tools);
      const body = document.createElement("div");
      body.className = "review-text";
      body.textContent = c.text;
      box.append(body);
    }
    return box;
  }
}

interface ReviewState { comments: ReviewComment[]; hover: number | null; drag: Range | null; deco: DecorationSet }

function buildDeco(doc: Text, comments: ReviewComment[], drag: Range | null, ctx: Ctx): DecorationSet {
  const out = [];
  const mark = (r: Range, cls: string) => {
    for (let n = clampLine(doc, r.from); n <= clampLine(doc, r.to); n++) {
      out.push(Decoration.line({ class: cls }).range(doc.line(n).from));
    }
  };
  for (const c of comments) {
    mark(c, "cm-review-line");
    out.push(Decoration.widget({ widget: new CommentWidget(c, ctx), block: true, side: 1 })
      .range(doc.line(clampLine(doc, c.to)).to));
  }
  if (drag) mark(drag, "cm-review-drag");
  return Decoration.set(out, true);
}

class PlusMarker extends GutterMarker {
  toDOM() {
    const s = document.createElement("span");
    s.className = "review-plus";
    s.textContent = "+";
    s.title = "Commenter cette ligne (glisser pour plusieurs lignes)";
    return s;
  }
}
const plus = new PlusMarker();

/** Ouvre un encart sur [from, to] (lignes 1-based). */
function openDraft(view: EditorView, ctx: Ctx, from: number, to: number) {
  const doc = view.state.doc;
  const code = doc.sliceString(doc.line(from).from, doc.line(to).to);
  focusId = ctx.store.add({ path: ctx.path, side: ctx.side, from, to, code });
}

/** Clic sur « + » : sélection existante qui contient la ligne, sinon glisser pour étendre. */
function startComment(view: EditorView, ctx: Ctx, line: number, event: MouseEvent) {
  event.preventDefault();
  const doc = view.state.doc;
  const sel = view.state.selection.main;
  if (!sel.empty) {
    const a = doc.lineAt(sel.from).number;
    const endLine = doc.lineAt(sel.to);
    const b = sel.to === endLine.from && endLine.number > a ? endLine.number - 1 : endLine.number;
    if (line >= a && line <= b) return openDraft(view, ctx, a, b);
  }
  let end = line;
  const range = (): Range => ({ from: Math.min(line, end), to: Math.max(line, end) });
  view.dispatch({ effects: setDrag.of(range()) });
  const move = (e: MouseEvent) => {
    const n = lineAtY(view, e.clientY);
    if (n !== null && n !== end) { end = n; view.dispatch({ effects: setDrag.of(range()) }); }
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    const r = range();
    view.dispatch({ effects: setDrag.of(null) });
    openDraft(view, ctx, r.from, r.to);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

/**
 * Commentaires de revue façon merge request : un « + » apparaît dans la gouttière au survol
 * d'une ligne ; clic (ou glisser sur plusieurs lignes) pour écrire une remarque.
 */
export function reviewComments(ctx: Ctx): Extension {
  const field = StateField.define<ReviewState>({
    create: (state) => {
      const comments = ctx.store.forFile(ctx.path, ctx.side);
      return { comments, hover: null, drag: null, deco: buildDeco(state.doc, comments, null, ctx) };
    },
    update(v, tr) {
      let { comments, hover, drag } = v;
      let rebuild = tr.docChanged;
      for (const e of tr.effects) {
        if (e.is(setComments)) { comments = e.value; rebuild = true; }
        if (e.is(setHover)) hover = e.value;
        if (e.is(setDrag)) { drag = e.value; rebuild = true; }
      }
      if (!rebuild && hover === v.hover) return v;
      return { comments, hover, drag, deco: rebuild ? buildDeco(tr.state.doc, comments, drag, ctx) : v.deco };
    },
    provide: (f) => EditorView.decorations.from(f, (s) => s.deco),
  });

  const sync = ViewPlugin.fromClass(class {
    private off: () => void;
    constructor(view: EditorView) {
      this.off = ctx.store.subscribe(() => queueMicrotask(() => {
        if (view.dom.isConnected) view.dispatch({ effects: setComments.of(ctx.store.forFile(ctx.path, ctx.side)) });
      }));
    }
    destroy() { this.off(); }
  });

  const hover = EditorView.domEventHandlers({
    mousemove(e, view) {
      if ((e.target as HTMLElement).closest(".review-box")) return;
      const n = lineAtY(view, e.clientY);
      if (n !== view.state.field(field).hover) view.dispatch({ effects: setHover.of(n) });
    },
    mouseleave(_e, view) {
      if (view.state.field(field).hover !== null) view.dispatch({ effects: setHover.of(null) });
    },
  });

  const plusGutter = gutter({
    class: "cm-review-gutter",
    lineMarker(view, block) {
      const st = view.state.field(field);
      return !st.drag && st.hover === view.state.doc.lineAt(block.from).number ? plus : null;
    },
    lineMarkerChange: (u) => u.transactions.some((t) => t.effects.some((e) => e.is(setHover) || e.is(setDrag))),
    initialSpacer: () => plus,
    domEventHandlers: {
      mousedown(view, block, event) {
        startComment(view, ctx, view.state.doc.lineAt(block.from).number, event as MouseEvent);
        return true;
      },
    },
  });

  return [field, sync, hover, plusGutter];
}
