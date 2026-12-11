import type { ChangedFile, FileDiffSource, GitBackend } from "./git-backend";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

const post = <T>(route: string, body: unknown) =>
  fetch(`/api/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => json<T>(r));

export class HttpGitBackend implements GitBackend {
  async status() {
    return json<{ root: string; files: ChangedFile[] }>(await fetch("/api/status"));
  }

  async diffSource(path: string) {
    return json<FileDiffSource>(await fetch(`/api/file?path=${encodeURIComponent(path)}`));
  }

  async save(path: string, content: string) { await post("save", { path, content }); }
  async stageContent(path: string, content: string) { await post("stage-content", { path, content }); }
  async stageFile(path: string) { await post("stage", { path }); }
  async unstageFile(path: string) { await post("unstage", { path }); }
  async commit(message: string) { return (await post<{ sha: string }>("commit", { message })).sha; }
}
