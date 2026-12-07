export type MemoryScope = "global" | "project" | "role";

export interface MemoryEntry {
  readonly id: string;
  readonly title: string;
  readonly scope: MemoryScope;
  readonly tags: readonly string[];
  readonly content: string;
  readonly priority: number;
  readonly updatedAt: string;
  readonly filePath?: string;
}

export interface MemoryInitQuery {
  readonly scope?: MemoryScope;
  readonly tags?: readonly string[];
  readonly project?: string;
  readonly repo?: string;
  readonly role?: string;
}

export interface MemoryIndexItem {
  readonly id: string;
  readonly title: string;
  readonly scope: MemoryScope;
  readonly tags: readonly string[];
}

export interface MemoryBootstrapOptions {
  readonly maxChars?: number;
  readonly kbTags?: readonly string[];
}

export interface MemoryBootstrapResult {
  readonly entries: readonly MemoryEntry[];
  readonly mergedMarkdown: string;
  readonly availablePatterns: readonly MemoryIndexItem[];
  readonly availableRepos: readonly MemoryIndexItem[];
  readonly kbTags: readonly string[];
  readonly truncated: boolean;
}

/**
 * Common init memory loaded by agents at session startup so they follow shared patterns.
 */
export interface MemoryStore {
  loadForInit(query?: MemoryInitQuery): Promise<readonly MemoryEntry[]>;
  bootstrap(query?: MemoryInitQuery, options?: MemoryBootstrapOptions): Promise<MemoryBootstrapResult>;
  listAll(): Promise<readonly MemoryEntry[]>;
  getById(id: string): Promise<MemoryEntry | undefined>;
  upsert(entry: MemoryEntry): Promise<MemoryEntry>;
  remove(id: string): Promise<boolean>;
}
