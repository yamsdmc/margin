import { StateEffect, StateField, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import type { Chunk } from "@codemirror/merge";
import { chunkRange, type Side } from "./decorations";

const MARGIN = 3; // context lines kept around each chunk
const MIN_HIDDEN = 4;

class CollapsedWidget extends WidgetType {
  constructor(readonly lines: number, readonly key: string, readonly onExpand: (key: string) => void) { super(); }
  eq(o: CollapsedWidget) { return o.lines === this.lines && o.key === this.key; }
  toDOM() {
    const el = document.createElement("div");
    el.className = "cm-diff-collapsed";
    el.textContent = `⋯  ${this.lines} unchanged line${this.lines === 1 ? "" : "s"}`;
    el.title = "Click to expand";
    el.addEventListener("mousedown", (e) => { e.preventDefault(); this.onExpand(this.key); });
    return el;
  }
  ignoreEvent() { return true; }
}

export const setCollapse = StateEffect.define<DecorationSet>();
export const collapseField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) if (e.is(setCollapse)) return e.value;
    return deco.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * Collapses identical regions between two chunks. A region's key is its first
 * line number on the HEAD side (which doesn't move), shared by both sides.
 */
export function buildCollapse(
  docs: Record<Side, Text>, chunks: readonly Chunk[], side: Side,
  expanded: ReadonlySet<string>, onExpand: (key: string) => void,
): DecorationSet {
  const doc = docs[side];
  const ranges: Range<Decoration>[] = [];
  const n = chunks.length;
  for (let i = 0; i <= n; i++) {
    // Identical region between chunk i-1 and chunk i (or the file edges).
    const prev = i > 0 ? chunks[i - 1]! : null;
    const next = i < n ? chunks[i]! : null;
    const from = prev ? chunkRange(prev, side).to : 0;
    const to = next ? chunkRange(next, side).from : doc.length + 1;
    const fromA = prev ? prev.toA : 0;
    if (to <= from || from > doc.length) continue;
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(Math.min(to - 1, doc.length)).number;
    const start = prev ? first + MARGIN : first;
    const end = next ? last - MARGIN : last;
    const key = String(fromA <= docs.a.length ? docs.a.lineAt(fromA).number : -1);
    if (end - start + 1 < MIN_HIDDEN || expanded.has(key)) continue;
    ranges.push(Decoration.replace({
      widget: new CollapsedWidget(end - start + 1, key, onExpand), block: true,
    }).range(doc.line(start).from, doc.line(end).to));
  }
  return Decoration.set(ranges, true);
}
