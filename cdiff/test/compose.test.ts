import { Text } from "@codemirror/state";
import { buildChunks, compose } from "../src/diff/chunks";

const doc = (s: string) => Text.of(s.split("\n"));
let seed = 42;
const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
const words = ["alpha", "beta", "gamma", "delta", "", "  x", "}"];
const randomDoc = () => Array.from({ length: 1 + rand(12) }, () => words[rand(words.length)]).join("\n") + (rand(2) ? "\n" : "");
const mutate = (s: string) => {
  const lines = s.split("\n");
  for (let k = 0; k < 1 + rand(4); k++) {
    const i = rand(lines.length + 1);
    const op = rand(3);
    if (op === 0) lines.splice(i, 0, words[rand(words.length)]!);
    else if (op === 1 && lines.length > 1) lines.splice(Math.min(i, lines.length - 1), 1);
    else lines[Math.min(i, lines.length - 1)] = "changed" + rand(9);
  }
  return lines.join("\n");
};

let fails = 0;
for (let t = 0; t < 3000; t++) {
  const sa = randomDoc(), sb = mutate(sa);
  const a = doc(sa), b = doc(sb), chunks = buildChunks(a, b);
  if (compose(a, b, chunks, () => true) !== sb) { fails++; if (fails < 4) console.log("all-B", JSON.stringify(sa), JSON.stringify(sb)); }
  if (compose(a, b, chunks, () => false) !== sa) { fails++; if (fails < 4) console.log("all-A", JSON.stringify(sa), JSON.stringify(sb)); }
}
console.log(fails === 0 ? "OK compose: 6000 cases" : `FAILURES: ${fails}`);
process.exit(fails ? 1 : 0);
