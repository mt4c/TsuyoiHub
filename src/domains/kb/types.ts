export interface KnowledgeEntry {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly sourceAgent?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface KnowledgeSearchQuery {
  readonly text: string;
  readonly tags?: readonly string[];
  readonly limit?: number;
}

export interface KnowledgeSearchResult {
  readonly entry: KnowledgeEntry;
  readonly score: number;
  readonly snippet?: string;
}

/**
 * Shared knowledge base for storing and retrieving knowledge gained across agent sessions.
 */
export interface KnowledgeBaseStore {
  search(query: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchResult[]>;
  getById(id: string): Promise<KnowledgeEntry | undefined>;
  save(entry: KnowledgeEntry): Promise<KnowledgeEntry>;
  remove(id: string): Promise<boolean>;
}
