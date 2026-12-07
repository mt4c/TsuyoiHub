import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/index.js";
import { TsuyoiHubRuntime } from "../../src/runtime.js";

const tempDirs: string[] = [];

function createTempHub(): TsuyoiHubRuntime {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsuyoi-mem-kb-"));
  tempDirs.push(dir);
  const paths = resolveHubPaths({ env: { TSUYOIHUB_HOME: dir } });
  return new TsuyoiHubRuntime({ paths });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Memory and Knowledge Base stores", () => {
  it("bootstraps global, repo, and role memory with progressive disclosure index", async () => {
    const runtime = createTempHub();
    await runtime.open();
    try {
      await runtime.memory.upsert({
        id: "patterns/code-review",
        title: "Code Review Pattern",
        scope: "role",
        tags: ["review", "quality"],
        content: "Check correctness and edge cases first.",
        priority: 70,
        updatedAt: new Date().toISOString(),
      });
      await runtime.memory.upsert({
        id: "repos/tsuyoihub",
        title: "TsuyoiHub Repo Rules",
        scope: "project",
        tags: ["tsuyoihub"],
        content: "Use strict TypeScript and node:sqlite FTS5.",
        priority: 85,
        updatedAt: new Date().toISOString(),
      });
      await runtime.kb.upsert({
        title: "SQLite WAL Mode",
        content: "Enable WAL mode for concurrent reads.",
        tags: ["sqlite", "perf"],
        scope: "global",
      });

      const kbTags = await runtime.kb.listTags();
      const result = await runtime.memory.bootstrap(
        { repo: "tsuyoihub", role: "code-review" },
        { kbTags },
      );

      expect(result.entries.map((e) => e.id)).toEqual([
        "global",
        "repos/tsuyoihub",
        "patterns/code-review",
      ]);
      expect(result.mergedMarkdown).toContain("Use strict TypeScript");
      expect(result.mergedMarkdown).toContain("Check correctness and edge cases first.");
      expect(result.availablePatterns.map((p) => p.id)).toEqual(["patterns/code-review"]);
      expect(result.availableRepos.map((r) => r.id)).toEqual(["repos/tsuyoihub"]);
      expect(result.kbTags).toEqual(["perf", "sqlite"]);
      expect(result.truncated).toBe(false);

      // Verify token/char budget truncation.
      const budgeted = await runtime.memory.bootstrap(
        { repo: "tsuyoihub", role: "code-review" },
        { maxChars: 120 },
      );
      expect(budgeted.truncated).toBe(true);
      expect(budgeted.entries.length).toBe(1);
    } finally {
      await runtime.close();
    }
  });

  it("persists KB Markdown files, searches with FTS5 BM25, and rebuilds index on a fresh DB", async () => {
    const runtime = createTempHub();
    await runtime.open();
    try {
      const saved = await runtime.kb.upsert({
        id: "windows-paths",
        title: "Windows Path Handling",
        summary: "Always use path.join on Windows",
        scope: "repo:tsuyoihub",
        tags: ["windows", "nodejs"],
        sourceAgent: "agent-alpha",
        content: "Use node:path helpers so backslash separators work reliably on Windows.",
      });
      await runtime.kb.upsert({
        id: "docker-cache",
        title: "Docker Layer Caching",
        scope: "global",
        tags: ["docker"],
        content: "Copy package-lock.json before source files to maximize layer cache hits.",
      });

      expect(saved.filePath && fs.existsSync(saved.filePath)).toBe(true);

      // Search with punctuation-heavy query that would break unsanitized FTS5.
      const results = await runtime.kb.search({
        text: "node:path windows",
        tags: ["windows"],
        scope: "repo:tsuyoihub",
      });
      expect(results.length).toBe(1);
      expect(results[0]?.entry.id).toBe("windows-paths");
      expect(results[0]?.score).toBeGreaterThan(0);

      // Simulate moving Markdown files to a new machine (delete state.db and reopen).
      await runtime.close();
      fs.rmSync(runtime.paths.dbPath, { force: true });

      const freshRuntime = new TsuyoiHubRuntime({ paths: runtime.paths });
      await freshRuntime.open();
      try {
        const afterReindex = await freshRuntime.kb.search({ text: "backslash" });
        expect(afterReindex.length).toBe(1);
        expect(afterReindex[0]?.entry.id).toBe("windows-paths");
        expect(afterReindex[0]?.entry.sourceAgent).toBe("agent-alpha");
      } finally {
        await freshRuntime.close();
      }
    } finally {
      await runtime.close();
    }
  });
});
