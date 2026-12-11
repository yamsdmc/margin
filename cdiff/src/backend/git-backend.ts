// Contrat entre l'UI et git. Aujourd'hui : HTTP (Vite). Demain dans cmux : pont Swift (WKWebView).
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
  /** Colle le prompt de revue dans le terminal d'origine (cmux). Absent : copie dans le presse-papiers. */
  sendPrompt?(text: string): Promise<void>;
}
