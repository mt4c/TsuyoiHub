import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, serializeFrontmatter, slugifyId } from "../../storage/frontmatter.js";
import type {
  MemoryBootstrapOptions,
  MemoryBootstrapResult,
  MemoryEntry,
  MemoryIndexItem,
  MemoryInitQuery,
  MemoryScope,
  MemoryStore,
} from "./types.js";

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function inferScopeFromPath(memoryDir: string, filePath: string): MemoryScope {
  const rel = path.relative(memoryDir, filePath).replace(/\\/g, "/");
  if (rel.startsWith("patterns/")) {
    return "role";
  }
  if (rel.startsWith("repos/")) {
    return "project";
  }
  return "global";
}

function inferIdFromPath(memoryDir: string, filePath: string): string {
  const rel = path.relative(memoryDir, filePath).replace(/\\/g, "/").replace(/\.md$/i, "");
  return rel;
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

export class FileMemoryStore implements MemoryStore {
  readonly memoryDir: string;

  constructor(memoryDir: string) {
    this.memoryDir = memoryDir;
  }

  private readEntryFile(filePath: string): MemoryEntry {
    const raw = fs.readFileSync(filePath, "utf8");
    const stat = fs.statSync(filePath);
    const { frontmatter, body } = parseFrontmatter(raw);
    const inferredScope = inferScopeFromPath(this.memoryDir, filePath);
    const rawScope = frontmatter["scope"];
    const scope: MemoryScope =
      rawScope === "global" || rawScope === "project" || rawScope === "role"
        ? rawScope
        : inferredScope;

    const id =
      typeof frontmatter["id"] === "string" && frontmatter["id"].trim().length > 0
        ? frontmatter["id"].trim()
        : inferIdFromPath(this.memoryDir, filePath);

    const title =
      typeof frontmatter["title"] === "string" && frontmatter["title"].trim().length > 0
        ? frontmatter["title"].trim()
        : id;

    const priority =
      typeof frontmatter["priority"] === "number" && Number.isFinite(frontmatter["priority"])
        ? frontmatter["priority"]
        : scope === "global"
          ? 100
          : scope === "project"
            ? 80
            : 60;

    const updatedAt =
      typeof frontmatter["updated_at"] === "string"
        ? frontmatter["updated_at"]
        : typeof frontmatter["updatedAt"] === "string"
          ? frontmatter["updatedAt"]
          : stat.mtime.toISOString();

    return {
      id,
      title,
      scope,
      tags: toStringArray(frontmatter["tags"]),
      content: body,
      priority,
      updatedAt,
      filePath,
    };
  }

  private resolveTargetFilePath(entry: MemoryEntry): string {
    if (entry.filePath) {
      return entry.filePath;
    }
    if (entry.scope === "global" && entry.id === "global") {
      return path.join(this.memoryDir, "global.md");
    }
    const baseName = slugifyId(entry.id.replace(/^(patterns|repos)\//, ""));
    if (entry.scope === "role") {
      return path.join(this.memoryDir, "patterns", `${baseName}.md`);
    }
    if (entry.scope === "project") {
      return path.join(this.memoryDir, "repos", `${baseName}.md`);
    }
    return path.join(this.memoryDir, `${baseName}.md`);
  }

  async listAll(): Promise<readonly MemoryEntry[]> {
    const files = listMarkdownFiles(this.memoryDir);
    const entries = files.map((filePath) => this.readEntryFile(filePath));
    entries.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
    return entries;
  }

  async loadForInit(query: MemoryInitQuery = {}): Promise<readonly MemoryEntry[]> {
    const all = await this.listAll();
    const repoKey = (query.repo ?? query.project)?.trim().toLowerCase();
    const roleKey = query.role?.trim().toLowerCase();
    const requestedTags = new Set((query.tags ?? []).map((t) => t.trim().toLowerCase()));

    return all.filter((entry) => {
      if (query.scope && entry.scope !== query.scope) {
        return false;
      }

      if (entry.scope === "global") {
        if (requestedTags.size === 0) {
          return true;
        }
        return entry.id === "global" || entry.tags.some((t) => requestedTags.has(t.toLowerCase()));
      }

      if (entry.scope === "project") {
        if (!repoKey) {
          return false;
        }
        const entrySlug = entry.id.replace(/^repos\//, "").toLowerCase();
        const fileSlug = entry.filePath
          ? path.basename(entry.filePath, ".md").toLowerCase()
          : "";
        return (
          entrySlug === repoKey ||
          fileSlug === repoKey ||
          entry.tags.some((t) => t.toLowerCase() === repoKey)
        );
      }

      if (entry.scope === "role") {
        if (!roleKey && requestedTags.size === 0) {
          return false;
        }
        const entrySlug = entry.id.replace(/^patterns\//, "").toLowerCase();
        const fileSlug = entry.filePath
          ? path.basename(entry.filePath, ".md").toLowerCase()
          : "";
        const matchesRole =
          roleKey !== undefined &&
          (entrySlug === roleKey ||
            fileSlug === roleKey ||
            entry.tags.some((t) => t.toLowerCase() === roleKey));
        const matchesTags =
          requestedTags.size > 0 &&
          entry.tags.some((t) => requestedTags.has(t.toLowerCase()));
        return matchesRole || matchesTags;
      }

      return false;
    });
  }

  async bootstrap(
    query: MemoryInitQuery = {},
    options: MemoryBootstrapOptions = {},
  ): Promise<MemoryBootstrapResult> {
    const all = await this.listAll();
    const active = await this.loadForInit(query);
    const maxChars = options.maxChars ?? 16_000;

    const availablePatterns: MemoryIndexItem[] = all
      .filter((e) => e.scope === "role")
      .map((e) => ({ id: e.id, title: e.title, scope: e.scope, tags: e.tags }));
    const availableRepos: MemoryIndexItem[] = all
      .filter((e) => e.scope === "project")
      .map((e) => ({ id: e.id, title: e.title, scope: e.scope, tags: e.tags }));

    const sections: string[] = [];
    const included: MemoryEntry[] = [];
    let currentLen = 0;
    let truncated = false;

    for (const entry of active) {
      const section = `## ${entry.title} (${entry.scope}:${entry.id})\n\n${entry.content}`;
      if (included.length > 0 && currentLen + section.length + 2 > maxChars) {
        truncated = true;
        break;
      }
      sections.push(section);
      included.push(entry);
      currentLen += section.length + 2;
    }

    const kbTags = [...(options.kbTags ?? [])].sort((a, b) => a.localeCompare(b));

    const indexLines: string[] = [];
    if (availablePatterns.length > 0) {
      indexLines.push(
        `- Available patterns: ${availablePatterns.map((p) => `${p.id} (${p.title})`).join(", ")}`,
      );
    }
    if (availableRepos.length > 0) {
      indexLines.push(
        `- Available repo memories: ${availableRepos.map((r) => r.id).join(", ")}`,
      );
    }
    if (kbTags.length > 0) {
      indexLines.push(`- Available KB tags: ${kbTags.join(", ")}`);
    }

    if (indexLines.length > 0) {
      sections.push(`## Progressive Disclosure Index\n\n${indexLines.join("\n")}`);
    }

    return {
      entries: included,
      mergedMarkdown: sections.join("\n\n"),
      availablePatterns,
      availableRepos,
      kbTags,
      truncated,
    };
  }

  async getById(id: string): Promise<MemoryEntry | undefined> {
    const all = await this.listAll();
    return all.find((entry) => entry.id === id);
  }

  async upsert(entry: MemoryEntry): Promise<MemoryEntry> {
    const existing = await this.getById(entry.id);
    const updatedAt = entry.updatedAt || new Date().toISOString();
    const targetPath = existing?.filePath ?? this.resolveTargetFilePath(entry);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });

    const markdown = serializeFrontmatter(
      {
        id: entry.id,
        title: entry.title,
        scope: entry.scope,
        tags: [...entry.tags],
        priority: entry.priority,
        updated_at: updatedAt,
      },
      entry.content,
    );
    fs.writeFileSync(targetPath, markdown, "utf8");

    return {
      ...entry,
      updatedAt,
      filePath: targetPath,
    };
  }

  async remove(id: string): Promise<boolean> {
    const existing = await this.getById(id);
    if (!existing?.filePath || !fs.existsSync(existing.filePath)) {
      return false;
    }
    fs.unlinkSync(existing.filePath);
    return true;
  }
}
