import { RotatingLogger } from "./logger.js";
import { RotatingMetricsStore } from "./metrics.js";
import { DEFAULT_RETENTION_DAYS } from "./rotation.js";

export * from "./rotation.js";
export * from "./logger.js";
export * from "./metrics.js";
export * from "./insights.js";

const PRUNE_INTERVAL_MS = 6 * 60 * 60_000; // Every 6 hours

export interface ObservabilityOptions {
  readonly logsDir: string;
  readonly metricsDir: string;
  readonly retentionDays?: number;
  readonly maxFileBytes?: number;
}

export interface PruneResult {
  readonly prunedLogFiles: number;
  readonly prunedMetricFiles: number;
  readonly retentionDays: number;
  readonly prunedAt: string;
}

/**
 * Coordinates auto-rotated logs and usage/latency metrics with automatic 30-day retention pruning.
 */
export class ObservabilityManager {
  readonly logger: RotatingLogger;
  readonly metrics: RotatingMetricsStore;
  readonly retentionDays: number;
  private pruneTimer: ReturnType<typeof setInterval> | undefined;

  constructor(options: ObservabilityOptions) {
    this.retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
    this.logger = new RotatingLogger({
      logsDir: options.logsDir,
      retentionDays: this.retentionDays,
      ...(options.maxFileBytes !== undefined ? { maxFileBytes: options.maxFileBytes } : {}),
    });
    this.metrics = new RotatingMetricsStore({
      metricsDir: options.metricsDir,
      retentionDays: this.retentionDays,
      ...(options.maxFileBytes !== undefined ? { maxFileBytes: options.maxFileBytes } : {}),
    });
  }

  start(): PruneResult {
    const result = this.pruneNow();
    if (!this.pruneTimer) {
      this.pruneTimer = setInterval(() => {
        this.pruneNow();
      }, PRUNE_INTERVAL_MS);
      this.pruneTimer.unref();
    }
    return result;
  }

  stop(): void {
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = undefined;
    }
  }

  pruneNow(now: Date = new Date()): PruneResult {
    const prunedLogFiles = this.logger.prune(now);
    const prunedMetricFiles = this.metrics.prune(now);
    return {
      prunedLogFiles,
      prunedMetricFiles,
      retentionDays: this.retentionDays,
      prunedAt: now.toISOString(),
    };
  }
}
