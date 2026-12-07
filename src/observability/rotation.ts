import fs from "node:fs";
import path from "node:path";

export const DEFAULT_RETENTION_DAYS = 30;
export const DEFAULT_MAX_ROTATED_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB

const MS_PER_DAY = 86_400_000;

export interface RotatedFileInfo {
  readonly filePath: string;
  readonly fileName: string;
  readonly dateKey: string;
  readonly segment: number;
  readonly sizeBytes: number;
}

export interface RetentionStats {
  readonly retentionDays: number;
  readonly maxFileBytes: number;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly oldestDate?: string;
  readonly newestDate?: string;
  readonly lastPrunedAt?: string;
  readonly lastPrunedCount: number;
}

export function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Lists all rotated JSONL files matching `<prefix>-YYYY-MM-DD(.<n>)?.jsonl`
 * sorted newest-first (descending date, descending segment).
 */
export function listRotatedFiles(dir: string, prefix: string): RotatedFileInfo[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const pattern = new RegExp(`^${escapeRegex(prefix)}-(\\d{4}-\\d{2}-\\d{2})(?:\\.(\\d+))?\\.jsonl$`);
  const results: RotatedFileInfo[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const match = pattern.exec(entry.name);
    if (!match?.[1]) {
      continue;
    }
    const filePath = path.join(dir, entry.name);
    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(filePath).size;
    } catch {
      continue;
    }
    results.push({
      filePath,
      fileName: entry.name,
      dateKey: match[1],
      segment: match[2] ? Number.parseInt(match[2], 10) : 0,
      sizeBytes,
    });
  }

  results.sort((a, b) => {
    const cmp = b.dateKey.localeCompare(a.dateKey);
    if (cmp !== 0) {
      return cmp;
    }
    return b.segment - a.segment;
  });

  return results;
}

/**
 * Resolves the active JSONL file path for `now`, rotating to a new daily file
 * or incrementing the segment index if the current file exceeds `maxFileBytes`.
 */
export function resolveActiveRotatedFile(
  dir: string,
  prefix: string,
  now: Date,
  maxFileBytes: number,
): string {
  fs.mkdirSync(dir, { recursive: true });
  const dateKey = formatUtcDateKey(now);
  const todayFiles = listRotatedFiles(dir, prefix).filter((f) => f.dateKey === dateKey);

  if (todayFiles.length === 0) {
    return path.join(dir, `${prefix}-${dateKey}.jsonl`);
  }

  const latest = todayFiles[0]!;
  if (latest.sizeBytes < maxFileBytes) {
    return latest.filePath;
  }

  const nextSegment = latest.segment + 1;
  return path.join(dir, `${prefix}-${dateKey}.${nextSegment}.jsonl`);
}

/**
 * Deletes rotated files older than `retentionDays` (default 30 days) relative to `now`.
 */
export function pruneExpiredRotatedFiles(
  dir: string,
  prefix: string,
  retentionDays: number = DEFAULT_RETENTION_DAYS,
  now: Date = new Date(),
): number {
  const cutoffDate = new Date(now.getTime() - retentionDays * MS_PER_DAY);
  const cutoffKey = formatUtcDateKey(cutoffDate);
  const files = listRotatedFiles(dir, prefix);
  let deleted = 0;

  for (const file of files) {
    if (file.dateKey < cutoffKey) {
      try {
        fs.unlinkSync(file.filePath);
        deleted++;
      } catch {
        // Ignore race if file was already removed.
      }
    }
  }

  return deleted;
}
