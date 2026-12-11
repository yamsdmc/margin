/** a = HEAD (code d'origine, à gauche) ; b = version locale (à droite). */
export type ReviewSide = "a" | "b";

/** Une remarque de revue attachée à une plage de lignes, comme dans une merge request. */
export interface ReviewComment {
  readonly id: string;
  readonly path: string;
  readonly side: ReviewSide;
  /** Lignes 1-based, inclusives. */
  readonly from: number;
  readonly to: number;
  /** Extrait du code au moment du commentaire : le prompt reste juste même si les lignes bougent. */
  readonly code: string;
  readonly text: string;
  /** Encart en cours d'écriture. */
  readonly editing: boolean;
  /** Jamais validé : « Annuler » le supprime. */
  readonly isNew: boolean;
  /** Texte avant « Modifier », restauré par « Annuler ». */
  readonly prevText?: string;
}

type NewComment = Pick<ReviewComment, "path" | "side" | "from" | "to" | "code">;

/** Remarques en attente d'envoi, gardées entre les rechargements de la page. */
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

  /** Remarques qui partiront dans le prompt (brouillons non vides compris). */
  sendable(): ReviewComment[] {
    return this.items.filter((c) => c.text.trim() !== "");
  }

  add(c: NewComment): string {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    this.items = [...this.items, { ...c, id, text: "", editing: true, isNew: true }];
    this.commit();
    return id;
  }

  /** `silent` : mémorise sans redessiner (frappe dans l'encart). */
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
      /* localStorage indisponible : on garde en mémoire */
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
