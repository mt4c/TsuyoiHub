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
  /** SQLite database (FTS5 search index and service bus state). */
  readonly dbPath: string;
  /** Hub configuration file path. */
  readonly configPath: string;
  /** Daemon runtime metadata (port, pid, lock). */
  readonly runtimeDir: string;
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
    dbPath: path.join(root, "tsuyoihub.db"),
    configPath: path.join(root, "config.json"),
    runtimeDir: path.join(root, "run"),
  };
}
