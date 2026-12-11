// Contract between the UI and git: HTTP (Vite) in the browser, Swift bridge (WKWebView) in cmux.
export type FileStatus = "modified" | "added" | "deleted" | "renamed" | "untracked";

export interface ChangedFile {
  path: string;
  origPath?: string;
  status: FileStatus;
  staged: boolean;
  unstaged: boolean;
}

export interface FileDiffSource {
  path: string;
  status: FileStatus;
  base: string;
  local: string;
  index: string;
  baseLabel: string;
  localEditable: boolean;
  binary: boolean;
}

export interface GitBackend {
  status(): Promise<{ root: string; files: ChangedFile[] }>;
  diffSource(path: string): Promise<FileDiffSource>;
  save(path: string, content: string): Promise<void>;
  stageContent(path: string, content: string): Promise<void>;
  stageFile(path: string): Promise<void>;
  unstageFile(path: string): Promise<void>;
  commit(message: string): Promise<string>;
  /** Pastes the review prompt into the originating terminal (cmux). When absent: copy to the clipboard. */
  sendPrompt?(text: string): Promise<void>;
}
