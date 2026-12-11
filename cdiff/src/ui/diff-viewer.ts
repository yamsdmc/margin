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
  /** Écrit ce contenu dans l'index git (staging bloc par bloc). */
  onStage(content: string): Promise<void>;
}

/** Ce que main.ts attend d'une vue de diff, côte à côte ou unifiée. */
export interface DiffViewer {
  readonly dom: HTMLElement;
  load(src: FileDiffSource): void;
  setIndex(index: string): void;
  next(): void;
  prev(): void;
  destroy(): void;
}
