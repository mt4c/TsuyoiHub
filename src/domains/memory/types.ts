export type MemoryScope = "global" | "project" | "role";

export interface MemoryEntry {
  readonly id: string;
  readonly title: string;
  readonly scope: MemoryScope;
  readonly tags: readonly string[];
  readonly content: string;
  readonly priority: number;
  readonly updatedAt: string;
}

export interface MemoryInitQuery {
  readonly scope?: MemoryScope;
  readonly tags?: readonly string[];
  readonly project?: string;
  readonly role?: string;
}

/**
 * Common init memory loaded by agents at session startup so they follow shared patterns.
 */
export interface MemoryStore {
  loadForInit(query?: MemoryInitQuery): Promise<readonly MemoryEntry[]>;
  getById(id: string): Promise<MemoryEntry | undefined>;
  upsert(entry: MemoryEntry): Promise<MemoryEntry>;
  remove(id: string): Promise<boolean>;
}
