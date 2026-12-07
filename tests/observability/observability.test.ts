import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/paths.js";
import { TsuyoiDaemon } from "../../src/daemon/server.js";
import { ObservabilityManager, listRotatedFiles } from "../../src/observability/index.js";

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe("Observability (auto-rotation, 30-day retention, metrics & logs)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it("rotates files by day and size and automatically deletes data older than 30 days", () => {
    const root = makeTempDir("tsuyoi-obs-");
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));

    const logsDir = path.join(root, "logs");
    const metricsDir = path.join(root, "metrics");
    const obs = new ObservabilityManager({
      logsDir,
      metricsDir,
      retentionDays: 30,
      maxFileBytes: 220, // Small threshold to trigger size rotation
    });

    const now = new Date("2026-06-15T12:00:00.000Z");
    const oldDate = new Date("2026-05-10T12:00:00.000Z"); // 36 days old (> 30 days)
    const recentDate = new Date("2026-06-01T12:00:00.000Z"); // 14 days old (<= 30 days)

    // Write old records (> 30 days)
    obs.logger.log({ level: "info", source: "test", message: "expired log" }, oldDate);
    obs.metrics.record({ kind: "http", name: "GET /old", ok: true, durationMs: 12 }, oldDate);

    // Write recent records (<= 30 days)
    obs.logger.log({ level: "info", source: "test", message: "recent log" }, recentDate);
    obs.metrics.record({ kind: "http", name: "GET /recent", ok: true, durationMs: 25 }, recentDate);

    // Write multiple records today to trigger size rotation + redaction
    for (let i = 0; i < 6; i++) {
      obs.logger.log(
        {
          level: i === 5 ? "error" : "info",
          source: "http",
          message: `request ${i}`,
          meta: { password: "should-never-appear", safe: "ok" },
        },
        now,
      );
      obs.metrics.record(
        {
          kind: "http",
          name: i % 2 === 0 ? "GET /api/kb/search" : "POST /mcp",
          ok: i !== 5,
          durationMs: (i + 1) * 10,
        },
        now,
      );
    }

    // Confirm size rotation created multiple segments for today
    const logFiles = listRotatedFiles(logsDir, "tsuyoi");
    expect(logFiles.filter((f) => f.dateKey === "2026-06-15").length).toBeGreaterThan(1);

    // Confirm >30d files were auto-pruned while recent files remain
    expect(logFiles.some((f) => f.dateKey === "2026-05-10")).toBe(false);
    expect(logFiles.some((f) => f.dateKey === "2026-06-01")).toBe(true);

    const metricFiles = listRotatedFiles(metricsDir, "metrics");
    expect(metricFiles.some((f) => f.dateKey === "2026-05-10")).toBe(false);
    expect(metricFiles.some((f) => f.dateKey === "2026-06-01")).toBe(true);

    // Confirm sensitive metadata redaction
    const logs = obs.logger.queryLogs({ limit: 20 });
    expect(logs.some((l) => l.meta?.["password"] === "[REDACTED]")).toBe(true);
    expect(JSON.stringify(logs)).not.toContain("should-never-appear");

    // Confirm metrics aggregation
    const summary = obs.metrics.getSummary("24h", now);
    expect(summary.totalRequests).toBe(6);
    expect(summary.errorCount).toBe(1);
    expect(summary.p95LatencyMs).toBeGreaterThanOrEqual(50);
    expect(summary.topOperations.length).toBe(2);
    expect(summary.timeSeries.length).toBe(24);
  });

  it("exposes Secret KB, metrics, and logs endpoints via daemon HTTP API", async () => {
    const home = makeTempDir("tsuyoi-daemon-obs-");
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

    // Web UI includes Dashboard charts, Secret KB, and Logs tabs
    const uiRes = await fetch(`${base}/`);
    expect(uiRes.status).toBe(200);
    const html = await uiRes.text();
    expect(html).toContain("Secret Knowledge Base");
    expect(html).toContain("chart-usage");
    expect(html).toContain("chart-latency");
    expect(html).toContain("30-day automatic deletion");

    // Secret KB HTTP lifecycle
    const st0 = (await (await fetch(`${base}/api/secret-kb/status`, { headers })).json()) as {
      initialized: boolean;
      unlocked: boolean;
    };
    expect(st0.initialized).toBe(false);

    const lockedSearch = await fetch(`${base}/api/secret-kb/search?q=test`, { headers });
    expect(lockedSearch.status).toBe(423);

    const initRes = await fetch(`${base}/api/secret-kb/init`, {
      method: "POST",
      headers,
      body: JSON.stringify({ password: "my-strong-password" }),
    });
    expect(initRes.status).toBe(200);

    const upsertRes = await fetch(`${base}/api/secret-kb/upsert`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "DB Password", content: "pg://secret@localhost" }),
    });
    expect(upsertRes.status).toBe(200);

    const searchRes = await fetch(`${base}/api/secret-kb/search?q=secret`, { headers });
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as { results: Array<{ entry: { title: string } }> };
    expect(searchJson.results[0]?.entry.title).toBe("DB Password");

    // Metrics & Logs APIs reflect recorded traffic
    const metricsRes = await fetch(`${base}/api/metrics?window=1h`, { headers });
    expect(metricsRes.status).toBe(200);
    const metrics = (await metricsRes.json()) as {
      totalRequests: number;
      retention: { retentionDays: number };
    };
    expect(metrics.totalRequests).toBeGreaterThan(0);
    expect(metrics.retention.retentionDays).toBe(30);

    const logsRes = await fetch(`${base}/api/logs?limit=50`, { headers });
    expect(logsRes.status).toBe(200);
    const logsJson = (await logsRes.json()) as {
      logs: Array<{ source: string; message: string }>;
      retention: { retentionDays: number };
    };
    expect(logsJson.logs.length).toBeGreaterThan(0);
    expect(logsJson.retention.retentionDays).toBe(30);
  });
});
