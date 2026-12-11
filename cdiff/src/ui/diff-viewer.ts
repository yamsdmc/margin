import type { FileDiffSource } from "../backend/git-backend";
import type { WhitespaceMode } from "../diff/chunks";

export interface DiffSettings {
  mode: "split" | "unified";
  whitespace: WhitespaceMode;
  collapse: boolean;
  syncScroll: boolean;
}

export interface ViewerCallbacks {
  onLocalChange(content: string): void;
  onChunksChange(count: number, current: number): void;
  /** Writes this content to the git index (chunk-by-chunk staging). */
  onStage(content: string): Promise<void>;
}

/** What main.ts expects from a diff view, side by side or unified. */
export interface DiffViewer {
  readonly dom: HTMLElement;
  load(src: FileDiffSource): void;
  setIndex(index: string): void;
  next(): void;
  prev(): void;
  destroy(): void;
}
