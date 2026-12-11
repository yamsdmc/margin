import type { ReviewComment } from "./review-store";

const fenceLang = (path: string) => path.split("/").pop()!.split(".").slice(1).pop() ?? "";

const lines = (c: ReviewComment) => (c.from === c.to ? `ligne ${c.from}` : `lignes ${c.from}-${c.to}`);

/** Le plus long fence de backticks présent dans le code, +1, pour ne jamais casser le bloc. */
function fence(code: string) {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((m) => m.length));
  return "`".repeat(longest + 1);
}

/**
 * Met en forme les remarques de revue en un prompt pour un agent de code :
 * pour chaque point, le fichier, les lignes, l'extrait de code, puis la remarque.
 */
export function buildReviewPrompt(comments: readonly ReviewComment[], repo: string): string {
  const sorted = [...comments].sort((x, y) =>
    x.path.localeCompare(y.path) || x.from - y.from || x.side.localeCompare(y.side));
  const n = sorted.length;
  const out = [
    `Voici ${n === 1 ? "mon retour" : `mes ${n} retours`} de revue sur les changements en cours` +
      `${repo ? ` du dépôt \`${repo}\`` : ""} (diff entre HEAD et la version locale).`,
    "Pour chaque point : le fichier, les lignes concernées, le code, puis ma remarque ou question.",
  ];
  sorted.forEach((c, i) => {
    const where = c.side === "a"
      ? `${lines(c)} de la version HEAD (code d'origine, modifié ou supprimé localement)`
      : `${lines(c)} de la version locale`;
    const f = fence(c.code);
    out.push(
      "",
      `## ${i + 1}. \`${c.path}\` : ${where}`,
      "",
      `${f}${fenceLang(c.path)}`,
      c.code,
      f,
      "",
      ...c.text.trim().split("\n").map((l) => `> ${l}`),
    );
  });
  out.push(
    "",
    "Traite les points dans l'ordre. Quand c'est une question, réponds-y avant de modifier le code.",
  );
  return out.join("\n");
}
