import { RangeSet, StateEffect, StateField, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutterLineClass, type DecorationSet } from "@codemirror/view";
import type { Chunk } from "@codemirror/merge";
import { kindOf, worthWordHighlight, type ChunkKind } from "../../diff/chunks";

export type Side = "a" | "b";

export const chunkRange = (c: Chunk, side: Side) =>
  side === "a" ? { from: c.fromA, to: c.toA, end: c.endA } : { from: c.fromB, to: c.toB, end: c.endB };

// ---------- Fond des lignes + mots modifiés ----------

export const setDecorations = StateEffect.define<DecorationSet>();
export const diffDecorations = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) if (e.is(setDecorations)) return e.value;
    return deco.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function buildDecorations(doc: Text, chunks: readonly Chunk[], side: Side): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const len = doc.length;
  for (const chunk of chunks) {
    const kind = kindOf(chunk);
    const { from, to, end } = chunkRange(chunk, side);
    if (from === to) {
      // Côté vide : un fin trait à l'endroit où le bloc s'insère.
      const line = doc.lineAt(Math.min(from, len));
      const cls = from > line.from || from > len ? "cm-diff-gap-after" : "cm-diff-gap-before";
      ranges.push(Decoration.line({ class: `${cls} cm-diff-gap-${kind}` }).range(line.from));
      continue;
    }
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(Math.min(end, len)).number;
    for (let n = first; n <= last; n++) {
      ranges.push(Decoration.line({ class: `cm-diff-line cm-diff-${kind}` }).range(doc.line(n).from));
    }
    if (kind !== "modified" || !worthWordHighlight(chunk)) continue;
    for (const ch of chunk.changes) {
      const s = from + (side === "a" ? ch.fromA : ch.fromB);
      const e = from + (side === "a" ? ch.toA : ch.toB);
      if (e > s) ranges.push(Decoration.mark({ class: "cm-diff-word" }).range(s, Math.min(e, len)));
    }
  }
  return Decoration.set(ranges, true);
}

// ---------- Couleur dans la colonne des numéros de ligne ----------

class KindMarker extends GutterMarker {
  constructor(readonly elementClass: string) { super(); }
  eq(other: KindMarker) { return other.elementClass === this.elementClass; }
}
const markers = Object.fromEntries(
  (["modified", "inserted", "deleted"] as const).map((k) => [k, new KindMarker(`cm-gutter-${k}`)]),
) as Record<ChunkKind, KindMarker>;

export const setGutter = StateEffect.define<RangeSet<GutterMarker>>();
export const diffGutter = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    for (const e of tr.effects) if (e.is(setGutter)) return e.value;
    return set.map(tr.changes);
  },
  provide: (f) => gutterLineClass.from(f),
});

export function buildGutter(doc: Text, chunks: readonly Chunk[], side: Side): RangeSet<GutterMarker> {
  const ranges: Range<GutterMarker>[] = [];
  for (const c of chunks) {
    const { from, to, end } = chunkRange(c, side);
    if (from === to) continue;
    const last = doc.lineAt(Math.min(end, doc.length)).number;
    for (let n = doc.lineAt(from).number; n <= last; n++) ranges.push(markers[kindOf(c)].range(doc.line(n).from));
  }
  return RangeSet.of(ranges, true);
}
