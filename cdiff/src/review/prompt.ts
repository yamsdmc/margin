import type { ReviewComment } from "./review-store";

const fenceLang = (path: string) => path.split("/").pop()!.split(".").slice(1).pop() ?? "";

const lines = (c: ReviewComment) => (c.from === c.to ? `line ${c.from}` : `lines ${c.from}-${c.to}`);

/** Longest backtick fence found in the code, +1, so the block never breaks. */
function fence(code: string) {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((m) => m.length));
  return "`".repeat(longest + 1);
}

/**
 * Formats review comments into a prompt for a coding agent:
 * for each point, the file, the lines, the code excerpt, then the comment.
 */
export function buildReviewPrompt(comments: readonly ReviewComment[], repo: string): string {
  const sorted = [...comments].sort((x, y) =>
    x.path.localeCompare(y.path) || x.from - y.from || x.side.localeCompare(y.side));
  const n = sorted.length;
  const out = [
    `Here ${n === 1 ? "is my review comment" : `are my ${n} review comments`} on the current changes` +
      `${repo ? ` in repo \`${repo}\`` : ""} (diff between HEAD and the working copy).`,
    `For ${n === 1 ? "this point" : "each point"}: the file, the lines, the code, then my comment or question.`,
  ];
  sorted.forEach((c, i) => {
    const where = c.side === "a"
      ? `${lines(c)} of HEAD (original code, changed or removed locally)`
      : `${lines(c)} of the working copy`;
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
    "Address the points in order. When a point is a question, answer it before changing the code.",
  );
  return out.join("\n");
}
