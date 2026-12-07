import fs from "node:fs";
import path from "node:path";
import type { HubPaths } from "../config/paths.js";
import type { MetricsWindow } from "./metrics.js";
import type { TsuyoiHubRuntime } from "../runtime.js";

export interface DiskUsageArea {
  id: string;
  label: string;
  bytes: number;
  files: number;
  percentage: number;
  portable: boolean;
}

export interface DiskUsageSummary {
  hubRoot: string;
  totalBytes: number;
  totalFiles: number;
  areas: DiskUsageArea[];
}

export interface PopularKnowledgeItem {
  id: string;
  title: string;
  scope: string;
  tags: string[];
  hits: number;
  lastUsedAt: string | null;
  updatedAt: string | null;
}

export interface RecentKnowledgeItem {
  id: string;
  title: string;
  scope: string;
  tags: string[];
  updatedAt: string;
}

export interface CountBucket {
  name: string;
  count: number;
}

export interface MemoryBudgetSummary {
  globalChars: number;
  totalMemoryChars: number;
  maxBootstrapChars: number;
  utilizationPct: number;
  patternCount: number;
  repoCount: number;
}

export interface SystemHealthSummary {
  uptimeSeconds: number;
  nodeVersion: string;
  platform: string;
  arch: string;
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  sseClients: number;
  secretKbInitialized: boolean;
  secretKbUnlocked: boolean;
  secretKbEntryCount: number;
}

export interface HubInsights {
  generatedAt: string;
  window: MetricsWindow;
  disk: DiskUsageSummary;
  mostUsedKnowledge: PopularKnowledgeItem[];
  recentKnowledge: RecentKnowledgeItem[];
  topTags: CountBucket[];
  scopes: CountBucket[];
  memoryBudget: MemoryBudgetSummary;
  tasksByStatus: Record<string, number>;
  agents: { total: number; online: number };
  health: SystemHealthSummary;
}

function statDirRecursive(dirPath: string): { bytes: number; files: number } {
  if (!fs.existsSync(dirPath)) {
    return { bytes: 0, files: 0 };
  }
  let bytes = 0;
  let files = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        // Skip .git internals from user data breakdown
        if (entry.name === ".git") continue;
        stack.push(fullPath);
      } else if (entry.isFile()) {
        try {
          bytes += fs.statSync(fullPath).size;
          files += 1;
        } catch {
          // ignore transient files
        }
      }
    }
  }
  return { bytes, files };
}

function statFiles(filePaths: string[]): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  for (const p of filePaths) {
    try {
      const st = fs.statSync(p);
      if (st.isFile()) {
        bytes += st.size;
        files += 1;
      }
    } catch {
      // missing file
    }
  }
  return { bytes, files };
}

export function computeDiskUsage(paths: HubPaths): DiskUsageSummary {
  const rawAreas: Array<{
    id: string;
    label: string;
    portable: boolean;
    stats: { bytes: number; files: number };
  }> = [
    { id: "kb", label: "Knowledge Base", portable: true, stats: statDirRecursive(paths.kbDir) },
    { id: "memory", label: "Common Memory", portable: true, stats: statDirRecursive(paths.memoryDir) },
    { id: "secret-kb", label: "Secret KB (Encrypted)", portable: true, stats: statDirRecursive(paths.secretKbDir) },
    {
      id: "state-db",
      label: "SQLite Index & Bus DB",
      portable: false,
      stats: statFiles([paths.dbPath, `${paths.dbPath}-wal`, `${paths.dbPath}-shm`]),
    },
    { id: "logs", label: "Rotated Logs (30d)", portable: false, stats: statDirRecursive(paths.logsDir) },
    { id: "metrics", label: "Rotated Metrics (30d)", portable: false, stats: statDirRecursive(paths.metricsDir) },
    {
      id: "config",
      label: "Config & Runtime",
      portable: false,
      stats: statFiles([paths.configPath, paths.localConfigPath, path.join(paths.root, ".gitignore")]),
    },
  ];

  const totalBytes = rawAreas.reduce((acc, item) => acc + item.stats.bytes, 0);
  const totalFiles = rawAreas.reduce((acc, item) => acc + item.stats.files, 0);

  const areas: DiskUsageArea[] = rawAreas.map((item) => ({
    id: item.id,
    label: item.label,
    bytes: item.stats.bytes,
    files: item.stats.files,
    percentage: totalBytes > 0 ? Math.round((item.stats.bytes / totalBytes) * 1000) / 10 : 0,
    portable: item.portable,
  }));

  return {
    hubRoot: paths.root,
    totalBytes,
    totalFiles,
    areas,
  };
}

export async function collectHubInsights(
  runtime: TsuyoiHubRuntime,
  options: {
    window?: MetricsWindow;
    sseClients?: number;
    startedAtMs?: number;
    now?: Date;
  } = {},
): Promise<HubInsights> {
  const window: MetricsWindow = options.window ?? "30d";
  const now = options.now ?? new Date();

  const [kbEntries, memoryDocs, agents, tasks] = await Promise.all([
    runtime.kb.listAll(),
    runtime.memory.listAll(),
    runtime.bus.listAgents(),
    runtime.bus.listTasks(),
  ]);

  const kbById = new Map(kbEntries.map((entry) => [entry.id, entry]));

  // Metrics-backed Most Used Knowledge
  const metricsSummary = runtime.observability.metrics.getSummary(window, now);
  const mostUsedKnowledge: PopularKnowledgeItem[] = metricsSummary.topKnowledge.map((item) => {
    const entry = kbById.get(item.id);
    return {
      id: item.id,
      title: entry?.title ?? item.title ?? item.id,
      scope: entry?.scope ?? "global",
      tags: entry ? [...entry.tags] : [],
      hits: item.hits,
      lastUsedAt: item.lastUsedAt,
      updatedAt: entry?.updatedAt ?? null,
    };
  });

  // Recently updated KB entries
  const recentKnowledge: RecentKnowledgeItem[] = [...kbEntries]
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .slice(0, 8)
    .map((entry) => ({
      id: entry.id,
      title: entry.title,
      scope: entry.scope,
      tags: [...entry.tags],
      updatedAt: entry.updatedAt,
    }));

  // Tag and scope distributions
  const tagCounts = new Map<string, number>();
  const scopeCounts = new Map<string, number>();
  for (const entry of kbEntries) {
    scopeCounts.set(entry.scope, (scopeCounts.get(entry.scope) ?? 0) + 1);
    for (const tag of entry.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const topTags: CountBucket[] = [...tagCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 12);

  const scopes: CountBucket[] = [...scopeCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // Common Init Memory character budget
  const globalChars = memoryDocs
    .filter((d) => d.scope === "global")
    .reduce((acc, d) => acc + d.content.length, 0);
  const totalMemoryChars = memoryDocs.reduce((acc, d) => acc + d.content.length, 0);
  const maxBootstrapChars = runtime.config.portable.memory?.maxBootstrapChars ?? 12_000;
  const utilizationPct =
    maxBootstrapChars > 0 ? Math.min(999, Math.round((globalChars / maxBootstrapChars) * 1000) / 10) : 0;

  const tasksByStatus: Record<string, number> = {
    open: 0,
    claimed: 0,
    completed: 0,
    failed: 0,
  };
  for (const task of tasks) {
    tasksByStatus[task.status] = (tasksByStatus[task.status] ?? 0) + 1;
  }

  const mem = process.memoryUsage();
  const secretStatus = runtime.secretKb.getStatus();
  const uptimeSeconds =
    options.startedAtMs !== undefined
      ? Math.max(0, Math.floor((now.getTime() - options.startedAtMs) / 1000))
      : Math.floor(process.uptime());

  return {
    generatedAt: now.toISOString(),
    window,
    disk: computeDiskUsage(runtime.paths),
    mostUsedKnowledge,
    recentKnowledge,
    topTags,
    scopes,
    memoryBudget: {
      globalChars,
      totalMemoryChars,
      maxBootstrapChars,
      utilizationPct,
      patternCount: memoryDocs.filter((d) => d.scope === "role").length,
      repoCount: memoryDocs.filter((d) => d.scope === "project").length,
    },
    tasksByStatus,
    agents: {
      total: agents.length,
      online: agents.filter((a) => now.getTime() - Date.parse(a.lastSeenAt) <= 5 * 60_000).length,
    },
    health: {
      uptimeSeconds,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
      sseClients: options.sseClients ?? 0,
      secretKbInitialized: secretStatus.initialized,
      secretKbUnlocked: secretStatus.unlocked,
      secretKbEntryCount: secretStatus.entryCount,
    },
  };
}
