/** a = HEAD (original code, left); b = working copy (right). */
export type ReviewSide = "a" | "b";

/** A review comment attached to a range of lines, as in a merge request. */
export interface ReviewComment {
  readonly id: string;
  readonly path: string;
  readonly side: ReviewSide;
  /** 1-based lines, inclusive. */
  readonly from: number;
  readonly to: number;
  /** Code excerpt at comment time: the prompt stays accurate even if the lines move. */
  readonly code: string;
  readonly text: string;
  /** Comment box being edited. */
  readonly editing: boolean;
  /** Never submitted: "Cancel" deletes it. */
  readonly isNew: boolean;
  /** Text before "Edit", restored by "Cancel". */
  readonly prevText?: string;
}

type NewComment = Pick<ReviewComment, "path" | "side" | "from" | "to" | "code">;

/** Comments waiting to be sent, kept across page reloads. */
export class ReviewStore {
  private items: ReviewComment[];
  private listeners = new Set<() => void>();

  constructor(private storageKey: string) {
    this.items = this.read();
  }

  all(): readonly ReviewComment[] {
    return this.items;
  }

  forFile(path: string, side: ReviewSide): ReviewComment[] {
    return this.items.filter((c) => c.path === path && c.side === side);
  }

  /** Comments that will go into the prompt (non-empty drafts included). */
  sendable(): ReviewComment[] {
    return this.items.filter((c) => c.text.trim() !== "");
  }

  add(c: NewComment): string {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    this.items = [...this.items, { ...c, id, text: "", editing: true, isNew: true }];
    this.commit();
    return id;
  }

  /** `silent`: store without redrawing (typing in the comment box). */
  update(id: string, patch: Partial<Omit<ReviewComment, "id">>, silent = false) {
    this.items = this.items.map((c) => (c.id === id ? { ...c, ...patch } : c));
    this.commit(silent);
  }

  remove(id: string) {
    this.items = this.items.filter((c) => c.id !== id);
    this.commit();
  }

  clear() {
    this.items = [];
    this.commit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private commit(silent = false) {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.items));
    } catch {
      /* localStorage unavailable: keep in memory */
    }
    if (!silent) for (const fn of this.listeners) fn();
  }

  private read(): ReviewComment[] {
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) ?? "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }
}
