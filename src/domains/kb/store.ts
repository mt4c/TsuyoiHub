import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, serializeFrontmatter, slugifyId } from "../../storage/frontmatter.js";
import type { TsuyoiSqliteStore } from "../../storage/sqlite.js";
import type {
  KnowledgeBaseStore,
  KnowledgeEntry,
  KnowledgeSearchQuery,
  KnowledgeSearchResult,
  KnowledgeUpsertInput,
} from "./types.js";

interface KbRow {
  id: string;
  title: string;
  summary: string;
  scope: string;
  tags_json: string;
  source_agent: string | null;
  content: string;
  file_path: string;
  created_at: string;
  updated_at: string;
}

interface KbSearchRow extends KbRow {
  score: number;
  snippet: string | null;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function rowToEntry(row: KbRow): KnowledgeEntry {
  let tags: string[] = [];
  try {
    tags = toStringArray(JSON.parse(row.tags_json));
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    title: row.title,
    ...(row.summary.length > 0 ? { summary: row.summary } : {}),
    scope: row.scope,
    content: row.content,
    tags,
    ...(row.source_agent ? { sourceAgent: row.source_agent } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    filePath: row.file_path,
  };
}

/**
 * Sanitizes freeform search text into safe FTS5 prefix tokens so punctuation
 * (hyphens, colons, slashes, quotes) never causes FTS5 syntax errors.
 */
function buildFtsMatchQuery(rawText: string): string | undefined {
  const tokens = rawText
    .replace(/["'()*^:;,/\\]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  if (tokens.length === 0) {
    return undefined;
  }

  return tokens.map((token) => `"${token}"*`).join(" AND ");
}

function listMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  const walk = (current: string): void => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        results.push(fullPath);
      }
    }
  };
  walk(dir);
  return results;
}

export class SqliteKnowledgeBaseStore implements KnowledgeBaseStore {
  readonly kbDir: string;
  private readonly sqlite: TsuyoiSqliteStore;

  constructor(kbDir: string, sqlite: TsuyoiSqliteStore) {
    this.kbDir = kbDir;
    this.sqlite = sqlite;
  }

  private indexEntry(entry: KnowledgeEntry, filePath: string): void {
    const db = this.sqlite.connection;
    const summary = entry.summary ?? "";
    const tagsJson = JSON.stringify([...entry.tags]);
    const tagsText = entry.tags.join(" ");

    db.prepare(
      `INSERT INTO kb_entries (id, title, summary, scope, tags_json, source_agent, content, file_path, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         summary = excluded.summary,
         scope = excluded.scope,
         tags_json = excluded.tags_json,
         source_agent = excluded.source_agent,
         content = excluded.content,
         file_path = excluded.file_path,
         updated_at = excluded.updated_at`,
    ).run(
      entry.id,
      entry.title,
      summary,
      entry.scope,
      tagsJson,
      entry.sourceAgent ?? null,
      entry.content,
      filePath,
      entry.createdAt,
      entry.updatedAt,
    );

    db.prepare("DELETE FROM kb_fts WHERE id = ?").run(entry.id);
    db.prepare(
      `INSERT INTO kb_fts (id, title, summary, tags, scope, content)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(entry.id, entry.title, summary, tagsText, entry.scope, entry.content);
  }

  async reindex(): Promise<number> {
    const db = this.sqlite.connection;
    db.exec("DELETE FROM kb_fts; DELETE FROM kb_entries;");

    const files = listMarkdownFiles(this.kbDir);
    let count = 0;
    for (const filePath of files) {
      const raw = fs.readFileSync(filePath, "utf8");
      const stat = fs.statSync(filePath);
      const { frontmatter, body } = parseFrontmatter(raw);
      const fallbackId = path.relative(this.kbDir, filePath).replace(/\\/g, "/").replace(/\.md$/i, "");
      const id =
        typeof frontmatter["id"] === "string" && frontmatter["id"].trim().length > 0
          ? frontmatter["id"].trim()
          : fallbackId;
      const title =
        typeof frontmatter["title"] === "string" && frontmatter["title"].trim().length > 0
          ? frontmatter["title"].trim()
          : id;
      const summary =
        typeof frontmatter["summary"] === "string" && frontmatter["summary"].trim().length > 0
          ? frontmatter["summary"].trim()
          : undefined;
      const scope =
        typeof frontmatter["scope"] === "string" && frontmatter["scope"].trim().length > 0
          ? frontmatter["scope"].trim()
          : "global";
      const sourceAgent =
        typeof frontmatter["source_agent"] === "string"
          ? frontmatter["source_agent"]
          : typeof frontmatter["sourceAgent"] === "string"
            ? frontmatter["sourceAgent"]
            : undefined;
      const createdAt =
        typeof frontmatter["created_at"] === "string"
          ? frontmatter["created_at"]
          : stat.birthtime.toISOString();
      const updatedAt =
        typeof frontmatter["updated_at"] === "string"
          ? frontmatter["updated_at"]
          : stat.mtime.toISOString();

      const entry: KnowledgeEntry = {
        id,
        title,
        ...(summary !== undefined ? { summary } : {}),
        scope,
        content: body,
        tags: toStringArray(frontmatter["tags"]),
        ...(sourceAgent !== undefined ? { sourceAgent } : {}),
        createdAt,
        updatedAt,
        filePath,
      };
      this.indexEntry(entry, filePath);
      count++;
    }

    return count;
  }

  async search(query: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchResult[]> {
    const db = this.sqlite.connection;
    const limit = query.limit ?? 10;
    const ftsQuery = buildFtsMatchQuery(query.text);
    const requestedTags = (query.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
    const scopeFilter = query.scope?.trim();

    let results: KnowledgeSearchResult[];

    if (!ftsQuery) {
      const rows = db
        .prepare("SELECT * FROM kb_entries ORDER BY updated_at DESC")
        .all() as unknown as KbRow[];
      results = rows.map((row) => ({
        entry: rowToEntry(row),
        score: 0,
      }));
    } else {
      const rows = db
        .prepare(
          `SELECT e.*, bm25(kb_fts) AS score, snippet(kb_fts, 5, '[', ']', '...', 24) AS snippet
           FROM kb_fts
           JOIN kb_entries e ON e.id = kb_fts.id
           WHERE kb_fts MATCH ?
           ORDER BY score ASC`,
        )
        .all(ftsQuery) as unknown as KbSearchRow[];

      results = rows.map((row) => ({
        entry: rowToEntry(row),
        // Invert SQLite BM25 (lower is better) into a positive relevance score.
        score: Number((-row.score).toFixed(6)),
        ...(row.snippet ? { snippet: row.snippet } : {}),
      }));
    }

    if (scopeFilter) {
      results = results.filter((r) => r.entry.scope === scopeFilter);
    }

    if (requestedTags.length > 0) {
      results = results.filter((r) => {
        const entryTags = new Set(r.entry.tags.map((t) => t.toLowerCase()));
        return requestedTags.every((t) => entryTags.has(t));
      });
    }

    return results.slice(0, limit);
  }

  async listAll(): Promise<readonly KnowledgeEntry[]> {
    const db = this.sqlite.connection;
    const rows = db
      .prepare("SELECT * FROM kb_entries ORDER BY updated_at DESC")
      .all() as unknown as KbRow[];
    return rows.map(rowToEntry);
  }

  async listTags(): Promise<readonly string[]> {
    const entries = await this.listAll();
    const tags = new Set<string>();
    for (const entry of entries) {
      for (const tag of entry.tags) {
        tags.add(tag);
      }
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
  }

  async getById(id: string): Promise<KnowledgeEntry | undefined> {
    const db = this.sqlite.connection;
    const row = db.prepare("SELECT * FROM kb_entries WHERE id = ?").get(id) as unknown as KbRow | undefined;
    return row ? rowToEntry(row) : undefined;
  }

  async save(entry: KnowledgeEntry): Promise<KnowledgeEntry> {
    const existing = await this.getById(entry.id);
    const filePath =
      entry.filePath ??
      existing?.filePath ??
      path.join(this.kbDir, `${slugifyId(entry.id)}.md`);

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const markdown = serializeFrontmatter(
      {
        id: entry.id,
        title: entry.title,
        summary: entry.summary,
        scope: entry.scope,
        tags: [...entry.tags],
        source_agent: entry.sourceAgent,
        created_at: entry.createdAt,
        updated_at: entry.updatedAt,
      },
      entry.content,
    );
    fs.writeFileSync(filePath, markdown, "utf8");

    const saved: KnowledgeEntry = {
      ...entry,
      filePath,
    };
    this.indexEntry(saved, filePath);
    return saved;
  }

  async upsert(input: KnowledgeUpsertInput): Promise<KnowledgeEntry> {
    const now = new Date().toISOString();
    const id = input.id?.trim() ? input.id.trim() : slugifyId(input.title);
    const existing = await this.getById(id);

    const entry: KnowledgeEntry = {
      id,
      title: input.title,
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      scope: input.scope?.trim() || existing?.scope || "global",
      content: input.content,
      tags: input.tags ? [...input.tags] : existing?.tags ?? [],
      ...(input.sourceAgent !== undefined
        ? { sourceAgent: input.sourceAgent }
        : existing?.sourceAgent !== undefined
          ? { sourceAgent: existing.sourceAgent }
          : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      ...(existing?.filePath !== undefined ? { filePath: existing.filePath } : {}),
    };

    return this.save(entry);
  }

  async remove(id: string): Promise<boolean> {
    const existing = await this.getById(id);
    if (!existing) {
      return false;
    }
    if (existing.filePath && fs.existsSync(existing.filePath)) {
      fs.unlinkSync(existing.filePath);
    }
    const db = this.sqlite.connection;
    db.prepare("DELETE FROM kb_fts WHERE id = ?").run(id);
    db.prepare("DELETE FROM kb_entries WHERE id = ?").run(id);
    return true;
  }
}
