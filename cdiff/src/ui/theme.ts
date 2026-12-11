import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

// Darcula palette (WebStorm / IntelliJ)
export const darculaTheme = EditorView.theme(
  {
    "&": { backgroundColor: "#2B2B2B", color: "#A9B7C6", height: "100%" },
    ".cm-scroller": { fontFamily: "'JetBrains Mono', Menlo, monospace", fontSize: "13px", lineHeight: "1.55" },
    ".cm-content": { caretColor: "#BBBBBB" },
    ".cm-cursor": { borderLeftColor: "#BBBBBB" },
    ".cm-gutters": { backgroundColor: "#313335", color: "#606366", border: "none", borderRight: "1px solid #3C3F41" },
    ".cm-activeLine": { backgroundColor: "#32323299" },
    ".cm-activeLineGutter": { backgroundColor: "#313335", color: "#A4A3A3" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "#214283 !important" },
  },
  { dark: true },
);

export const darculaHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.bool, t.null], color: "#CC7832" },
    { tag: [t.string, t.special(t.string), t.regexp], color: "#6A8759" },
    { tag: t.number, color: "#6897BB" },
    { tag: [t.comment, t.lineComment, t.blockComment], color: "#808080", fontStyle: "italic" },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#FFC66D" },
    { tag: [t.propertyName, t.attributeName], color: "#9876AA" },
    { tag: [t.typeName, t.className], color: "#A9B7C6" },
    { tag: [t.tagName], color: "#E8BF6A" },
    { tag: t.meta, color: "#BBB529" },
    { tag: t.heading, color: "#CC7832", fontWeight: "bold" },
  ]),
);
