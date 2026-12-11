import type { Extension } from "@codemirror/state";
import { drawSelection, highlightActiveLine, highlightActiveLineGutter, lineNumbers } from "@codemirror/view";
import { darculaHighlight, darculaTheme } from "./theme";
import { languageFor } from "./languages";

export const editorBase = (path: string): Extension[] => [
  lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(),
  darculaTheme, darculaHighlight, languageFor(path),
];

/** Plus petit remplacement transformant `from` en `to` (garde curseur et historique propres). */
export function minimalChange(from: string, to: string) {
  let s = 0;
  while (s < from.length && s < to.length && from[s] === to[s]) s++;
  let e = 0;
  while (e < from.length - s && e < to.length - s && from[from.length - 1 - e] === to[to.length - 1 - e]) e++;
  return { from: s, to: from.length - e, insert: to.slice(s, to.length - e) };
}
