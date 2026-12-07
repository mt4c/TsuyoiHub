export interface KnowledgeEntry {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly scope: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly sourceAgent?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly filePath?: string;
}

export interface KnowledgeUpsertInput {
  readonly id?: string;
  readonly title: string;
  readonly summary?: string;
  readonly scope?: string;
  readonly content: string;
  readonly tags?: readonly string[];
  readonly sourceAgent?: string;
}

export interface KnowledgeSearchQuery {
  readonly text: string;
  readonly tags?: readonly string[];
  readonly scope?: string;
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
  reindex(): Promise<number>;
  search(query: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchResult[]>;
  listAll(): Promise<readonly KnowledgeEntry[]>;
  listTags(): Promise<readonly string[]>;
  getById(id: string): Promise<KnowledgeEntry | undefined>;
  save(entry: KnowledgeEntry): Promise<KnowledgeEntry>;
  upsert(input: KnowledgeUpsertInput): Promise<KnowledgeEntry>;
  remove(id: string): Promise<boolean>;
}
