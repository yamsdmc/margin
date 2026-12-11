import type { ChangedFile, FileDiffSource, GitBackend } from "./git-backend";

/** Configuration injectée par `cmux jdiff` dans la page (dépôt ouvert). */
export interface CmuxConfig {
  repo: string;
  /** Terminal d'où `cmux jdiff` a été lancé (UUID de surface). */
  terminal?: string;
}

interface BridgeReply<T> { ok: boolean; result?: T; error?: string }

interface CdiffHandler { postMessage(body: unknown): Promise<unknown> }

const handler = (): CdiffHandler | undefined =>
  (window as unknown as { webkit?: { messageHandlers?: { cdiffGit?: CdiffHandler } } })
    .webkit?.messageHandlers?.cdiffGit;

export const cmuxConfig = (): CmuxConfig | undefined =>
  handler() ? (window as unknown as { __CDIFF__?: CmuxConfig }).__CDIFF__ : undefined;

/** Accès git via le pont Swift de cmux (WKScriptMessageHandlerWithReply « cdiffGit »). */
export class CmuxBridgeGitBackend implements GitBackend {
  constructor(private config: CmuxConfig) {}

  private async call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const reply = (await handler()!.postMessage({ method, params: { repo: this.config.repo, ...params } })) as BridgeReply<T>;
    if (!reply?.ok) throw new Error(reply?.error ?? "Erreur du pont git cmux");
    return reply.result as T;
  }

  status() { return this.call<{ root: string; files: ChangedFile[] }>("status"); }
  diffSource(path: string) { return this.call<FileDiffSource>("diffSource", { path }); }
  async save(path: string, content: string) { await this.call("save", { path, content }); }
  async stageContent(path: string, content: string) { await this.call("stageContent", { path, content }); }
  async stageFile(path: string) { await this.call("stageFile", { path }); }
  async unstageFile(path: string) { await this.call("unstageFile", { path }); }
  commit(message: string) { return this.call<string>("commit", { message }); }
  async sendPrompt(text: string) { await this.call("sendPrompt", { text, terminal: this.config.terminal }); }
}
