import os from "node:os";
import path from "node:path";

export const DEFAULT_HUB_DIRNAME = ".tsuyoihub";
export const HUB_HOME_ENV_VAR = "TSUYOIHUB_HOME";

export interface HubPaths {
  /** Root directory for all local TsuyoiHub state (default: ~/.tsuyoihub). */
  readonly root: string;
  /** Markdown + YAML frontmatter documents for common init memory. */
  readonly memoryDir: string;
  /** Markdown + YAML frontmatter documents for the shared knowledge base. */
  readonly kbDir: string;
  /** Encrypted secret knowledge base vault and entry files (safe to commit to Git). */
  readonly secretKbDir: string;
  /** Portable, non-secret hub configuration (safe to commit to Git). */
  readonly configPath: string;
  /** Machine-local overrides and daemon bearer token (gitignored). */
  readonly localConfigPath: string;
  /** SQLite database (rebuildable FTS5 index and ephemeral service bus state, gitignored). */
  readonly dbPath: string;
  /** Daemon runtime metadata (port, pid, lock, gitignored). */
  readonly runtimeDir: string;
  /** Auto-rotated daily log files with 30-day retention (gitignored). */
  readonly logsDir: string;
  /** Auto-rotated daily usage and latency metric files with 30-day retention (gitignored). */
  readonly metricsDir: string;
}

export interface ResolveHubPathsOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}

/**
 * Resolves the local-first storage layout under `~/.tsuyoihub/` (or `$TSUYOIHUB_HOME`).
 */
export function resolveHubPaths(options: ResolveHubPathsOptions = {}): HubPaths {
  const env = options.env ?? process.env;
  const override = env[HUB_HOME_ENV_VAR]?.trim();
  const root = override
    ? path.resolve(override)
    : path.join(options.homeDir ?? os.homedir(), DEFAULT_HUB_DIRNAME);

  return {
    root,
    memoryDir: path.join(root, "memory"),
    kbDir: path.join(root, "kb"),
    secretKbDir: path.join(root, "secret-kb"),
    configPath: path.join(root, "config.yaml"),
    localConfigPath: path.join(root, "local.yaml"),
    dbPath: path.join(root, "state.db"),
    runtimeDir: path.join(root, "run"),
    logsDir: path.join(root, "logs"),
    metricsDir: path.join(root, "metrics"),
  };
}
