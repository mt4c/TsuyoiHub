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

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogRecord {
  readonly ts: string;
  readonly level: LogLevel;
  readonly source: string;
  readonly message: string;
  readonly method?: string;
  readonly path?: string;
  readonly statusCode?: number;
  readonly durationMs?: number;
  readonly tool?: string;
  readonly meta?: Record<string, unknown>;
}

export interface LogQueryOptions {
  readonly level?: LogLevel;
  readonly source?: string;
  readonly search?: string;
  readonly sinceIso?: string;
  readonly limit?: number;
}

export interface RotatingLoggerOptions {
  readonly logsDir: string;
  readonly prefix?: string;
  readonly retentionDays?: number;
  readonly maxFileBytes?: number;
}

const SENSITIVE_KEY_RE = /(password|token|secret|authorization|cookie|key|ciphertext)/i;

function sanitizeMeta(meta: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!meta) {
    return undefined;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    clean[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : v;
  }
  return clean;
}

export class RotatingLogger {
  readonly logsDir: string;
  readonly prefix: string;
  readonly retentionDays: number;
  readonly maxFileBytes: number;
  private lastDateKey: string | undefined;
  private lastPrunedAt: string | undefined;
  private lastPrunedCount = 0;

  constructor(options: RotatingLoggerOptions) {
    this.logsDir = options.logsDir;
    this.prefix = options.prefix ?? "tsuyoi";
    this.retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
    this.maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_ROTATED_FILE_BYTES;
  }

  log(
    entry: Omit<LogRecord, "ts"> & { readonly ts?: string },
    now: Date = entry.ts ? new Date(entry.ts) : new Date(),
  ): LogRecord {
    const dateKey = formatUtcDateKey(now);
    if (this.lastDateKey !== dateKey) {
      this.lastDateKey = dateKey;
      this.prune(now);
    }

    const sanitizedMeta = sanitizeMeta(entry.meta);
    const record: LogRecord = {
      ts: entry.ts ?? now.toISOString(),
      level: entry.level,
      source: entry.source,
      message: entry.message,
      ...(entry.method !== undefined ? { method: entry.method } : {}),
      ...(entry.path !== undefined ? { path: entry.path } : {}),
      ...(entry.statusCode !== undefined ? { statusCode: entry.statusCode } : {}),
      ...(entry.durationMs !== undefined ? { durationMs: Math.round(entry.durationMs * 100) / 100 } : {}),
      ...(entry.tool !== undefined ? { tool: entry.tool } : {}),
      ...(sanitizedMeta !== undefined ? { meta: sanitizedMeta } : {}),
    };

    const targetFile = resolveActiveRotatedFile(this.logsDir, this.prefix, now, this.maxFileBytes);
    fs.appendFileSync(targetFile, `${JSON.stringify(record)}\n`, "utf8");
    return record;
  }

  info(source: string, message: string, extra?: Partial<Omit<LogRecord, "ts" | "level" | "source" | "message">>): LogRecord {
    return this.log({ level: "info", source, message, ...extra });
  }

  warn(source: string, message: string, extra?: Partial<Omit<LogRecord, "ts" | "level" | "source" | "message">>): LogRecord {
    return this.log({ level: "warn", source, message, ...extra });
  }

  error(source: string, message: string, extra?: Partial<Omit<LogRecord, "ts" | "level" | "source" | "message">>): LogRecord {
    return this.log({ level: "error", source, message, ...extra });
  }

  debug(source: string, message: string, extra?: Partial<Omit<LogRecord, "ts" | "level" | "source" | "message">>): LogRecord {
    return this.log({ level: "debug", source, message, ...extra });
  }

  prune(now: Date = new Date()): number {
    const deleted = pruneExpiredRotatedFiles(this.logsDir, this.prefix, this.retentionDays, now);
    this.lastPrunedAt = now.toISOString();
    this.lastPrunedCount = deleted;
    return deleted;
  }

  getRetentionStats(): RetentionStats {
    const files = listRotatedFiles(this.logsDir, this.prefix);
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

  queryLogs(options: LogQueryOptions = {}): readonly LogRecord[] {
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 1000);
    const searchLower = options.search?.trim().toLowerCase();
    const sourceLower = options.source?.trim().toLowerCase();
    const sinceDateKey = options.sinceIso ? options.sinceIso.slice(0, 10) : undefined;
    const files = listRotatedFiles(this.logsDir, this.prefix);

    const matched: LogRecord[] = [];
    for (const file of files) {
      if (sinceDateKey && file.dateKey < sinceDateKey) {
        break;
      }
      let raw: string;
      try {
        raw = fs.readFileSync(file.filePath, "utf8");
      } catch {
        continue;
      }
      const lines = raw.split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]?.trim();
        if (!line) {
          continue;
        }
        let record: LogRecord;
        try {
          record = JSON.parse(line) as LogRecord;
        } catch {
          continue;
        }
        if (options.sinceIso && record.ts < options.sinceIso) {
          continue;
        }
        if (options.level && record.level !== options.level) {
          continue;
        }
        if (sourceLower && !record.source.toLowerCase().includes(sourceLower)) {
          continue;
        }
        if (searchLower) {
          const hay = `${record.message} ${record.source} ${record.path ?? ""} ${record.tool ?? ""}`.toLowerCase();
          if (!hay.includes(searchLower)) {
            continue;
          }
        }
        matched.push(record);
        if (matched.length >= limit) {
          return matched;
        }
      }
    }

    return matched;
  }
}
