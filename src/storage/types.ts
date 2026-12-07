/**
 * Represents a Markdown document with structured YAML frontmatter stored on disk.
 */
export interface MarkdownDocument<TFrontmatter extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string;
  readonly filePath: string;
  readonly frontmatter: TFrontmatter;
  readonly body: string;
}

/**
 * Contract for the local SQLite database backing FTS5 search and service bus state.
 */
export interface SqliteStore {
  readonly dbPath: string;
  open(): Promise<void>;
  close(): Promise<void>;
}
