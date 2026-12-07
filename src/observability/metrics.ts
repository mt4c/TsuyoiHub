import fs from "node:fs";
import {
  DEFAULT_MAX_ROTATED_FILE_BYTES,
  DEFAULT_RETENTION_DAYS,
  formatUtcDateKey,
  listRotatedFiles,
  pruneExpiredRotatedFiles,
  resolveActiveRotatedFile,
  type RetentionStats,
} from "./rotation.js";

export type MetricKind = "http" | "mcp" | "kb" | "secret_kb" | "bus" | "memory";
export type MetricsWindow = "1h" | "24h" | "7d" | "30d";

export interface MetricEvent {
  readonly ts: string;
  readonly kind: MetricKind;
  readonly name: string;
  readonly method?: string;
  readonly statusCode?: number;
  readonly ok: boolean;
  readonly durationMs: number;
  readonly resourceId?: string;
  readonly resourceTitle?: string;
}

export interface OperationMetricSummary {
  readonly kind: MetricKind;
  readonly name: string;
  readonly count: number;
  readonly errorCount: number;
  readonly avgLatencyMs: number;
  readonly p95LatencyMs: number;
}

export interface KindMetricSummary {
  readonly kind: MetricKind;
  readonly count: number;
  readonly errorCount: number;
  readonly avgLatencyMs: number;
  readonly p95LatencyMs: number;
}

export interface MetricsTimeBucket {
  readonly bucketStart: string;
  readonly label: string;
  readonly count: number;
  readonly errorCount: number;
  readonly avgLatencyMs: number;
  readonly p95LatencyMs: number;
}

export interface ResourceUsageSummary {
  readonly id: string;
  readonly title?: string;
  readonly hits: number;
  readonly lastUsedAt: string;
}

export interface MetricsDashboardSummary {
  readonly window: MetricsWindow;
  readonly generatedAt: string;
  readonly totalRequests: number;
  readonly errorCount: number;
  readonly errorRate: number;
  readonly avgLatencyMs: number;
  readonly p50LatencyMs: number;
  readonly p95LatencyMs: number;
  readonly p99LatencyMs: number;
  readonly maxLatencyMs: number;
  readonly byKind: readonly KindMetricSummary[];
  readonly topOperations: readonly OperationMetricSummary[];
  readonly topKnowledge: readonly ResourceUsageSummary[];
  readonly timeSeries: readonly MetricsTimeBucket[];
  readonly retention: RetentionStats;
}

export interface RotatingMetricsOptions {
  readonly metricsDir: string;
  readonly prefix?: string;
  readonly retentionDays?: number;
  readonly maxFileBytes?: number;
}

const WINDOW_CONFIG: Record<
  MetricsWindow,
  { readonly totalMs: number; readonly buckets: number }
> = {
  "1h": { totalMs: 60 * 60_000, buckets: 12 },
  "24h": { totalMs: 24 * 60 * 60_000, buckets: 24 },
  "7d": { totalMs: 7 * 24 * 60 * 60_000, buckets: 14 },
  "30d": { totalMs: 30 * 24 * 60 * 60_000, buckets: 30 },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round2(sorted[idx]!);
}

function formatBucketLabel(date: Date, window: MetricsWindow): string {
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const mo = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  if (window === "1h" || window === "24h") {
    return `${hh}:${mm}`;
  }
  return `${mo}-${dd}`;
}

export function normalizeMetricsWindow(raw: string | null | undefined): MetricsWindow {
  if (raw === "1h" || raw === "24h" || raw === "7d" || raw === "30d") {
    return raw;
  }
  return "24h";
}

export class RotatingMetricsStore {
  readonly metricsDir: string;
  readonly prefix: string;
  readonly retentionDays: number;
  readonly maxFileBytes: number;
  private lastDateKey: string | undefined;
  private lastPrunedAt: string | undefined;
  private lastPrunedCount = 0;

  constructor(options: RotatingMetricsOptions) {
    this.metricsDir = options.metricsDir;
    this.prefix = options.prefix ?? "metrics";
    this.retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
    this.maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_ROTATED_FILE_BYTES;
  }

  record(
    event: Omit<MetricEvent, "ts"> & { readonly ts?: string },
    now: Date = event.ts ? new Date(event.ts) : new Date(),
  ): MetricEvent {
    const dateKey = formatUtcDateKey(now);
    if (this.lastDateKey !== dateKey) {
      this.lastDateKey = dateKey;
      this.prune(now);
    }

    const record: MetricEvent = {
      ts: event.ts ?? now.toISOString(),
      kind: event.kind,
      name: event.name,
      ...(event.method !== undefined ? { method: event.method } : {}),
      ...(event.statusCode !== undefined ? { statusCode: event.statusCode } : {}),
      ok: event.ok,
      durationMs: round2(Math.max(0, event.durationMs)),
      ...(event.resourceId !== undefined ? { resourceId: event.resourceId } : {}),
      ...(event.resourceTitle !== undefined ? { resourceTitle: event.resourceTitle } : {}),
    };

    const targetFile = resolveActiveRotatedFile(this.metricsDir, this.prefix, now, this.maxFileBytes);
    fs.appendFileSync(targetFile, `${JSON.stringify(record)}\n`, "utf8");
    return record;
  }

  prune(now: Date = new Date()): number {
    const deleted = pruneExpiredRotatedFiles(this.metricsDir, this.prefix, this.retentionDays, now);
    this.lastPrunedAt = now.toISOString();
    this.lastPrunedCount = deleted;
    return deleted;
  }

  getRetentionStats(): RetentionStats {
    const files = listRotatedFiles(this.metricsDir, this.prefix);
    const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
    const newest = files[0]?.dateKey;
    const oldest = files[files.length - 1]?.dateKey;
    return {
      retentionDays: this.retentionDays,
      maxFileBytes: this.maxFileBytes,
      fileCount: files.length,
      totalBytes,
      ...(oldest !== undefined ? { oldestDate: oldest } : {}),
      ...(newest !== undefined ? { newestDate: newest } : {}),
      ...(this.lastPrunedAt !== undefined ? { lastPrunedAt: this.lastPrunedAt } : {}),
      lastPrunedCount: this.lastPrunedCount,
    };
  }

  private readEventsSince(sinceMs: number, nowMs: number): MetricEvent[] {
    const sinceDateKey = formatUtcDateKey(new Date(sinceMs));
    const files = listRotatedFiles(this.metricsDir, this.prefix);
    const events: MetricEvent[] = [];

    for (const file of files) {
      if (file.dateKey < sinceDateKey) {
        break;
      }
      let raw: string;
      try {
        raw = fs.readFileSync(file.filePath, "utf8");
      } catch {
        continue;
      }
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }
        try {
          const ev = JSON.parse(trimmed) as MetricEvent;
          const evMs = Date.parse(ev.ts);
          if (Number.isFinite(evMs) && evMs >= sinceMs && evMs <= nowMs) {
            events.push(ev);
          }
        } catch {
          continue;
        }
      }
    }

    return events;
  }

  getSummary(window: MetricsWindow = "24h", now: Date = new Date()): MetricsDashboardSummary {
    const cfg = WINDOW_CONFIG[window];
    const nowMs = now.getTime();
    const startMs = nowMs - cfg.totalMs;
    const bucketMs = cfg.totalMs / cfg.buckets;
    const events = this.readEventsSince(startMs, nowMs);

    const requestEvents = events.filter((e) => e.name !== "kb.hit");
    const latencies = requestEvents.map((e) => e.durationMs).sort((a, b) => a - b);
    const totalRequests = requestEvents.length;
    const errorCount = requestEvents.filter((e) => !e.ok).length;
    const sumLatency = latencies.reduce((acc, v) => acc + v, 0);

    const bucketArrays: { count: number; errorCount: number; latencies: number[] }[] = Array.from(
      { length: cfg.buckets },
      () => ({ count: 0, errorCount: 0, latencies: [] }),
    );

    const byKindMap = new Map<MetricKind, { count: number; errorCount: number; latencies: number[] }>();
    const byOpMap = new Map<
      string,
      { kind: MetricKind; name: string; count: number; errorCount: number; latencies: number[] }
    >();
    const kbUsageMap = new Map<string, { id: string; title?: string; hits: number; lastUsedAt: string }>();

    for (const ev of events) {
      if (ev.name === "kb.hit" && ev.resourceId) {
        const existing = kbUsageMap.get(ev.resourceId);
        if (existing) {
          existing.hits += 1;
          if (ev.ts > existing.lastUsedAt) {
            existing.lastUsedAt = ev.ts;
          }
          if (ev.resourceTitle && !existing.title) {
            existing.title = ev.resourceTitle;
          }
        } else {
          kbUsageMap.set(ev.resourceId, {
            id: ev.resourceId,
            ...(ev.resourceTitle ? { title: ev.resourceTitle } : {}),
            hits: 1,
            lastUsedAt: ev.ts,
          });
        }
        continue;
      }

      const evMs = Date.parse(ev.ts);
      const bucketIdx = Math.min(cfg.buckets - 1, Math.max(0, Math.floor((evMs - startMs) / bucketMs)));
      const bucket = bucketArrays[bucketIdx]!;
      bucket.count += 1;
      if (!ev.ok) {
        bucket.errorCount += 1;
      }
      bucket.latencies.push(ev.durationMs);

      const kindStats = byKindMap.get(ev.kind) ?? { count: 0, errorCount: 0, latencies: [] };
      kindStats.count += 1;
      if (!ev.ok) {
        kindStats.errorCount += 1;
      }
      kindStats.latencies.push(ev.durationMs);
      byKindMap.set(ev.kind, kindStats);

      const opKey = `${ev.kind}:${ev.name}`;
      const opStats = byOpMap.get(opKey) ?? {
        kind: ev.kind,
        name: ev.name,
        count: 0,
        errorCount: 0,
        latencies: [],
      };
      opStats.count += 1;
      if (!ev.ok) {
        opStats.errorCount += 1;
      }
      opStats.latencies.push(ev.durationMs);
      byOpMap.set(opKey, opStats);
    }

    const byKind: KindMetricSummary[] = [...byKindMap.entries()]
      .map(([kind, stats]) => {
        const sorted = [...stats.latencies].sort((a, b) => a - b);
        const avg = stats.count > 0 ? round2(sorted.reduce((s, v) => s + v, 0) / stats.count) : 0;
        return {
          kind,
          count: stats.count,
          errorCount: stats.errorCount,
          avgLatencyMs: avg,
          p95LatencyMs: percentile(sorted, 95),
        };
      })
      .sort((a, b) => b.count - a.count);

    const topOperations: OperationMetricSummary[] = [...byOpMap.values()]
      .map((stats) => {
        const sorted = [...stats.latencies].sort((a, b) => a - b);
        const avg = stats.count > 0 ? round2(sorted.reduce((s, v) => s + v, 0) / stats.count) : 0;
        return {
          kind: stats.kind,
          name: stats.name,
          count: stats.count,
          errorCount: stats.errorCount,
          avgLatencyMs: avg,
          p95LatencyMs: percentile(sorted, 95),
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const topKnowledge: ResourceUsageSummary[] = [...kbUsageMap.values()]
      .sort((a, b) => b.hits - a.hits || b.lastUsedAt.localeCompare(a.lastUsedAt))
      .slice(0, 10);

    const timeSeries: MetricsTimeBucket[] = bucketArrays.map((bucket, idx) => {
      const bucketDate = new Date(startMs + idx * bucketMs);
      const sorted = [...bucket.latencies].sort((a, b) => a - b);
      const avg = bucket.count > 0 ? round2(sorted.reduce((s, v) => s + v, 0) / bucket.count) : 0;
      return {
        bucketStart: bucketDate.toISOString(),
        label: formatBucketLabel(bucketDate, window),
        count: bucket.count,
        errorCount: bucket.errorCount,
        avgLatencyMs: avg,
        p95LatencyMs: percentile(sorted, 95),
      };
    });

    return {
      window,
      generatedAt: now.toISOString(),
      totalRequests,
      errorCount,
      errorRate: totalRequests > 0 ? round2((errorCount / totalRequests) * 100) : 0,
      avgLatencyMs: totalRequests > 0 ? round2(sumLatency / totalRequests) : 0,
      p50LatencyMs: percentile(latencies, 50),
      p95LatencyMs: percentile(latencies, 95),
      p99LatencyMs: percentile(latencies, 99),
      maxLatencyMs: latencies.length > 0 ? round2(latencies[latencies.length - 1]!) : 0,
      byKind,
      topOperations,
      topKnowledge,
      timeSeries,
      retention: this.getRetentionStats(),
    };
  }
}
