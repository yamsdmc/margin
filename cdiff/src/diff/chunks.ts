import type { Text } from "@codemirror/state";
import { Chunk } from "@codemirror/merge";

export type ChunkKind = "modified" | "inserted" | "deleted";
export type WhitespaceMode = "none" | "trim" | "all";

export const kindOf = (c: Chunk): ChunkKind =>
  c.fromA === c.toA ? "inserted" : c.fromB === c.toB ? "deleted" : "modified";

const sliceA = (doc: Text, c: Chunk) => doc.sliceString(Math.min(c.fromA, doc.length), Math.min(c.toA, doc.length));
const sliceB = (doc: Text, c: Chunk) => doc.sliceString(Math.min(c.fromB, doc.length), Math.min(c.toB, doc.length));

function normalize(text: string, mode: WhitespaceMode): string {
  if (mode === "all") return text.replace(/\s+/g, "");
  if (mode === "trim") return text.split("\n").map((l) => l.trim()).filter((l) => l !== "").join("\n");
  return text;
}

export function buildChunks(a: Text, b: Text): readonly Chunk[] {
  return Chunk.build(a, b, { scanLimit: 5000, timeout: 200 });
}

/** Masque les blocs qui ne diffèrent que par des espaces (option « Ignorer les espaces »). */
export function visibleChunks(a: Text, b: Text, chunks: readonly Chunk[], mode: WhitespaceMode): readonly Chunk[] {
  if (mode === "none") return chunks;
  return chunks.filter((c) => normalize(sliceA(a, c), mode) !== normalize(sliceB(b, c), mode));
}

/** Le surlignage au mot n'a de sens que si le bloc est majoritairement identique (comme JetBrains). */
export function worthWordHighlight(chunk: Chunk): boolean {
  const size = Math.max(chunk.toA - chunk.fromA, chunk.toB - chunk.fromB, 1);
  const changed = chunk.changes.reduce((n, c) => n + Math.max(c.toA - c.fromA, c.toB - c.fromB), 0);
  return changed / size < 0.5;
}

/** Recouvrement de deux plages ; une plage vide « touche » une plage à la même position. */
export function overlaps(aFrom: number, aTo: number, bFrom: number, bTo: number): boolean {
  if (aFrom === aTo || bFrom === bTo) return aFrom <= bTo && bFrom <= aTo;
  return aFrom < bTo && bFrom < aTo;
}

/**
 * Reconstruit un document en prenant, pour chaque bloc, la version B (useB) ou A.
 * Sert au staging bloc par bloc : contenu de l'index = HEAD + blocs cochés.
 */
export function compose(a: Text, b: Text, chunks: readonly Chunk[], useB: (c: Chunk) => boolean): string {
  let out = "";
  let posA = 0;
  for (const c of chunks) {
    out += a.sliceString(posA, Math.min(c.fromA, a.length));
    if (useB(c)) {
      let ins = sliceB(b, c);
      // Bloc en fin de fichier : un des deux côtés n'a pas de saut de ligne final.
      if (c.fromB > b.length) out = out.replace(/\n$/, "");
      if (c.fromA > a.length && ins) ins = "\n" + ins.replace(/\n$/, "");
      out += ins;
    } else {
      out += sliceA(a, c);
    }
    posA = Math.min(c.toA, a.length);
  }
  return out + a.sliceString(posA);
}
