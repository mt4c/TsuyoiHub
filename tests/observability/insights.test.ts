import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/paths.js";
import { TsuyoiDaemon } from "../../src/daemon/server.js";
import type { HubInsights } from "../../src/observability/insights.js";

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe("Hub Insights API (/api/insights) and Web UI", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it("computes disk usage breakdown, most used knowledge, memory budget, tags, and daemon health", async () => {
    const home = makeTempDir("tsuyoi-insights-");
    cleanups.push(() => fs.rmSync(home, { recursive: true, force: true }));

    const paths = resolveHubPaths({ env: { TSUYOIHUB_HOME: home } });
    const daemon = new TsuyoiDaemon({ paths, host: "127.0.0.1", port: 0, tray: false });
    const status = await daemon.start();
    cleanups.push(() => daemon.stop());

    const base = `http://${status.host}:${status.port}`;
    const headers = {
      authorization: `Bearer ${daemon.token}`,
      "content-type": "application/json",
    };

    // Seed two KB entries
    await fetch(`${base}/api/kb/upsert`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: "ts-strict-guide",
        title: "TypeScript Strict Mode Guide",
        scope: "global",
        tags: ["typescript", "best-practices"],
        content: "Enable exactOptionalPropertyTypes and noUncheckedIndexedAccess.",
      }),
    });
    await fetch(`${base}/api/kb/upsert`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: "sqlite-fts5-tips",
        title: "SQLite FTS5 Tips",
        scope: "repo:tsuyoihub",
        tags: ["sqlite", "best-practices"],
        content: "Use BM25 ranking for fast full-text queries.",
      }),
    });

    // Trigger 3 searches matching the first entry and 1 matching the second
    await fetch(`${base}/api/kb/search?q=exactOptionalPropertyTypes`, { headers });
    await fetch(`${base}/api/kb/search?q=exactOptionalPropertyTypes`, { headers });
    await fetch(`${base}/api/kb/search?q=exactOptionalPropertyTypes`, { headers });
    await fetch(`${base}/api/kb/search?q=BM25`, { headers });

    // Query insights
    const res = await fetch(`${base}/api/insights?window=24h`, { headers });
    expect(res.status).toBe(200);
    const insights = (await res.json()) as HubInsights;

    // Disk usage breakdown
    expect(insights.disk.totalBytes).toBeGreaterThan(0);
    expect(insights.disk.totalFiles).toBeGreaterThan(0);
    const kbArea = insights.disk.areas.find((a) => a.id === "kb");
    const dbArea = insights.disk.areas.find((a) => a.id === "state-db");
    expect(kbArea?.files).toBe(2);
    expect(kbArea?.bytes).toBeGreaterThan(0);
    expect(kbArea?.portable).toBe(true);
    expect(dbArea?.portable).toBe(false);

    // Most Used Knowledge ranked by hits
    expect(insights.mostUsedKnowledge.length).toBeGreaterThanOrEqual(2);
    expect(insights.mostUsedKnowledge[0]?.id).toBe("ts-strict-guide");
    expect(insights.mostUsedKnowledge[0]?.hits).toBe(3);
    expect(insights.mostUsedKnowledge[1]?.id).toBe("sqlite-fts5-tips");
    expect(insights.mostUsedKnowledge[1]?.hits).toBe(1);

    // Tag & scope analytics
    expect(insights.topTags[0]).toEqual({ name: "best-practices", count: 2 });
    expect(insights.scopes.some((s) => s.name === "repo:tsuyoihub" && s.count === 1)).toBe(true);

    // Memory budget & daemon health
    expect(insights.memoryBudget.maxBootstrapChars).toBeGreaterThan(0);
    expect(insights.health.nodeVersion).toBe(process.version);
    expect(insights.health.rssBytes).toBeGreaterThan(0);

    // Web UI includes the new insight panels
    const uiHtml = await (await fetch(`${base}/`)).text();
    expect(uiHtml).toContain("Disk Usage Breakdown");
    expect(uiHtml).toContain("Most Used Knowledge");
    expect(uiHtml).toContain("Memory Budget &amp; KB Analytics");
    expect(uiHtml).toContain("Daemon Health &amp; Quick Connect");
  });
});
