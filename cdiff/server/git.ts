import { execFile, spawn } from "node:child_process";
import { readFile, writeFile, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const MAX_BYTES = 4 * 1024 * 1024;

export type FileStatus = "modified" | "added" | "deleted" | "renamed" | "untracked";

export interface ChangedFile {
  path: string;
  origPath?: string;
  status: FileStatus;
  /** Des changements sont dans l'index (inclus dans le prochain commit). */
  staged: boolean;
  /** Des changements ne sont pas encore dans l'index. */
  unstaged: boolean;
}

export interface FileDiffSource {
  path: string;
  status: FileStatus;
  base: string;
  local: string;
  /** Contenu actuel de l'index (ce qui partira au commit). */
  index: string;
  baseLabel: string;
  localEditable: boolean;
  binary: boolean;
}

export class GitRepo {
  private constructor(readonly root: string) {}

  static async open(dir: string): Promise<GitRepo> {
    const { stdout } = await run("git", ["rev-parse", "--show-toplevel"], { cwd: dir });
    return new GitRepo(stdout.trim());
  }

  private git(args: string[]) {
    return run("git", args, { cwd: this.root, maxBuffer: MAX_BYTES * 2, encoding: "buffer" });
  }

  private safePath(p: string): string {
    const abs = resolve(this.root, p);
    if (!abs.startsWith(this.root + sep)) throw new Error(`Chemin hors du dépôt : ${p}`);
    return abs;
  }

  async status(): Promise<ChangedFile[]> {
    const { stdout } = await this.git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
    const parts = stdout.toString("utf8").split("\0").filter(Boolean);
    const files: ChangedFile[] = [];
    for (let i = 0; i < parts.length; i++) {
      const entry = parts[i]!;
      const xy = entry.slice(0, 2);
      const path = entry.slice(3);
      const flags = { staged: xy[0] !== " " && xy[0] !== "?", unstaged: xy[1] !== " " };
      if (xy === "??") files.push({ path, status: "untracked", ...flags });
      else if (xy.includes("R")) files.push({ path, origPath: parts[++i], status: "renamed", ...flags });
      else if (xy.includes("D")) files.push({ path, status: "deleted", ...flags });
      else if (xy.includes("A")) files.push({ path, status: "added", ...flags });
      else files.push({ path, status: "modified", ...flags });
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  private async headSha(): Promise<string> {
    try {
      return (await this.git(["rev-parse", "--short", "HEAD"])).stdout.toString().trim();
    } catch {
      return "";
    }
  }

  private async readHead(path: string): Promise<Buffer> {
    try {
      return (await this.git(["show", `HEAD:${path}`])).stdout;
    } catch {
      return Buffer.alloc(0);
    }
  }

  private async readIndex(path: string): Promise<Buffer | null> {
    try {
      return (await this.git(["show", `:${path}`])).stdout;
    } catch {
      return null; // absent de l'index
    }
  }

  private async readLocal(path: string): Promise<Buffer> {
    const abs = this.safePath(path);
    try {
      const s = await stat(abs);
      if (s.size > MAX_BYTES) throw new Error("Fichier trop gros pour le diff");
      return await readFile(abs);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return Buffer.alloc(0);
      throw e;
    }
  }

  async diffSource(path: string): Promise<FileDiffSource> {
    this.safePath(path);
    const file = (await this.status()).find((f) => f.path === path);
    const status = file?.status ?? "modified";
    const [base, local, index, sha] = await Promise.all([
      this.readHead(file?.origPath ?? path),
      this.readLocal(path),
      this.readIndex(path),
      this.headSha(),
    ]);
    const binary = base.includes(0) || local.includes(0);
    return {
      path,
      status,
      base: binary ? "" : base.toString("utf8"),
      local: binary ? "" : local.toString("utf8"),
      index: binary ? "" : (index ?? base).toString("utf8"),
      baseLabel: sha ? `HEAD (${sha})` : "HEAD",
      localEditable: status !== "deleted" && !binary,
      binary,
    };
  }

  async save(path: string, content: string): Promise<void> {
    await writeFile(this.safePath(path), content, "utf8");
  }

  /** Écrit un contenu précis dans l'index, sans toucher au fichier (staging bloc par bloc). */
  async stageContent(path: string, content: string): Promise<void> {
    const abs = this.safePath(path);
    const sha = (await this.gitInput(["hash-object", "-w", "--stdin"], content)).trim();
    const ls = (await this.git(["ls-files", "-s", "--", path])).stdout.toString().trim();
    let mode = ls.split(" ")[0];
    if (!mode) mode = (await stat(abs).catch(() => null))?.mode! & 0o111 ? "100755" : "100644";
    await this.git(["update-index", "--add", "--cacheinfo", `${mode},${sha},${path}`]);
  }

  async stageFile(path: string): Promise<void> {
    this.safePath(path);
    await this.git(["add", "-A", "--", path]);
  }

  async unstageFile(path: string): Promise<void> {
    this.safePath(path);
    if (await this.headSha()) await this.git(["reset", "-q", "--", path]);
    else await this.git(["rm", "-q", "--cached", "--", path]);
  }

  async commit(message: string): Promise<string> {
    if (!message.trim()) throw new Error("Message de commit vide");
    await this.git(["commit", "-q", "-m", message]);
    return this.headSha();
  }

  private gitInput(args: string[], input: string): Promise<string> {
    return new Promise((ok, ko) => {
      const p = spawn("git", args, { cwd: this.root });
      let out = "";
      let err = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("close", (code) => (code === 0 ? ok(out) : ko(new Error(err || `git ${args[0]} a échoué`))));
      p.stdin.end(input);
    });
  }
}
