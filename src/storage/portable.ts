import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveHubPaths, type HubPaths } from "../config/index.js";

export const HUB_GITIGNORE_CONTENT = `# Machine-local secrets & overrides
local.yaml

# Rebuildable SQLite FTS5 index & ephemeral service bus state
state.db
state.db-shm
state.db-wal

# Daemon runtime files
run/

# Auto-rotated machine-local logs & usage/latency metrics (30-day retention)
logs/
metrics/

# OS & editor files
.DS_Store
Thumbs.db
*.swp
*.tmp
`;

export const DEFAULT_CONFIG_YAML = `# TsuyoiHub portable configuration (safe to commit to Git)
# Machine-local overrides and daemon bearer tokens belong in local.yaml (gitignored).
version: 1
`;

export const DEFAULT_GLOBAL_MEMORY_MD = `---
id: global
title: Global Agent Memory
scope: global
tags:
  - common
priority: 100
---

# Global Rules

Add shared rules and patterns here that every agent should load on startup.
`;

export const PORTABLE_ROOT_FILES = ["config.yaml"] as const;
export const PORTABLE_SUBDIRS = ["memory", "kb", "secret-kb"] as const;

export interface InitHubOptions {
  readonly paths?: HubPaths;
  readonly git?: boolean;
  readonly remote?: string;
}

export interface InitHubResult {
  readonly paths: HubPaths;
  readonly createdFiles: readonly string[];
  readonly gitInitialized: boolean;
  readonly initialCommitCreated: boolean;
  readonly remote?: string;
}

export interface ExportHubOptions {
  readonly destination: string;
  readonly paths?: HubPaths;
  readonly force?: boolean;
  readonly git?: boolean;
  readonly remote?: string;
}

export interface ExportHubResult {
  readonly sourceRoot: string;
  readonly destination: string;
  readonly copiedFiles: readonly string[];
  readonly gitInitialized: boolean;
  readonly initialCommitCreated: boolean;
  readonly remote?: string;
}

export interface ImportHubOptions {
  readonly source: string;
  readonly paths?: HubPaths;
  readonly overwrite?: boolean;
}

export interface ImportHubResult {
  readonly source: string;
  readonly targetRoot: string;
  readonly copiedFiles: readonly string[];
  readonly skippedFiles: readonly string[];
}

function runGit(cwd: string, args: readonly string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function hasGitCommit(cwd: string): boolean {
  try {
    runGit(cwd, ["rev-parse", "--verify", "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

function hasGitConfigValue(cwd: string, key: string): boolean {
  try {
    return runGit(cwd, ["config", "--get", key]).length > 0;
  } catch {
    return false;
  }
}

function configureGitRepo(
  repoDir: string,
  remote?: string,
): { gitInitialized: boolean; initialCommitCreated: boolean } {
  const gitDir = path.join(repoDir, ".git");
  let gitInitialized = false;

  if (!fs.existsSync(gitDir)) {
    runGit(repoDir, ["init"]);
    gitInitialized = true;
  }

  if (remote) {
    let hasOrigin = false;
    try {
      runGit(repoDir, ["remote", "get-url", "origin"]);
      hasOrigin = true;
    } catch {
      hasOrigin = false;
    }
    if (hasOrigin) {
      runGit(repoDir, ["remote", "set-url", "origin", remote]);
    } else {
      runGit(repoDir, ["remote", "add", "origin", remote]);
    }
  }

  let initialCommitCreated = false;
  if (!hasGitCommit(repoDir)) {
    runGit(repoDir, ["add", "-A"]);
    const status = runGit(repoDir, ["status", "--porcelain"]);
    if (status.length > 0) {
      const commitArgs: string[] = [];
      if (!hasGitConfigValue(repoDir, "user.name")) {
        commitArgs.push("-c", "user.name=TsuyoiHub");
      }
      if (!hasGitConfigValue(repoDir, "user.email")) {
        commitArgs.push("-c", "user.email=tsuyoihub@local");
      }
      commitArgs.push("commit", "-m", "Initialize TsuyoiHub data");
      runGit(repoDir, commitArgs);
      initialCommitCreated = true;
    }
  }

  return { gitInitialized, initialCommitCreated };
}

function collectFilesRecursive(baseDir: string, currentDir: string, out: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(baseDir, fullPath, out);
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, fullPath));
    }
  }
}

function writeIfMissing(filePath: string, content: string, createdFiles: string[], root: string): void {
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, "utf8");
    createdFiles.push(path.relative(root, filePath));
  }
}

/**
 * Initializes the local TsuyoiHub data directory with a Git-safe layout.
 * Re-running on an existing or cloned hub directory is safe and non-destructive.
 */
export function initHub(options: InitHubOptions = {}): InitHubResult {
  const paths = options.paths ?? resolveHubPaths();
  const createdFiles: string[] = [];

  fs.mkdirSync(paths.root, { recursive: true });
  fs.mkdirSync(paths.memoryDir, { recursive: true });
  fs.mkdirSync(path.join(paths.memoryDir, "patterns"), { recursive: true });
  fs.mkdirSync(path.join(paths.memoryDir, "repos"), { recursive: true });
  fs.mkdirSync(paths.kbDir, { recursive: true });
  fs.mkdirSync(paths.secretKbDir, { recursive: true });
  fs.mkdirSync(paths.runtimeDir, { recursive: true });
  fs.mkdirSync(paths.logsDir, { recursive: true });
  fs.mkdirSync(paths.metricsDir, { recursive: true });

  writeIfMissing(path.join(paths.root, ".gitignore"), HUB_GITIGNORE_CONTENT, createdFiles, paths.root);
  writeIfMissing(paths.configPath, DEFAULT_CONFIG_YAML, createdFiles, paths.root);
  writeIfMissing(path.join(paths.memoryDir, "global.md"), DEFAULT_GLOBAL_MEMORY_MD, createdFiles, paths.root);

  const shouldUseGit = Boolean(options.git || options.remote);
  let gitInitialized = false;
  let initialCommitCreated = false;

  if (shouldUseGit) {
    const gitResult = configureGitRepo(paths.root, options.remote);
    gitInitialized = gitResult.gitInitialized;
    initialCommitCreated = gitResult.initialCommitCreated;
  }

  return {
    paths,
    createdFiles,
    gitInitialized,
    initialCommitCreated,
    ...(options.remote !== undefined ? { remote: options.remote } : {}),
  };
}

/**
 * Exports only portable hub data (config.yaml, memory/, kb/, .gitignore) to a target directory,
 * excluding machine-local secrets (local.yaml), SQLite state (state.db*), runtime locks, and .git.
 */
export function exportHub(options: ExportHubOptions): ExportHubResult {
  const paths = options.paths ?? resolveHubPaths();
  const destination = path.resolve(options.destination);

  if (!fs.existsSync(paths.root)) {
    throw new Error(`Hub directory does not exist: ${paths.root}. Run "tsuyoi init" first.`);
  }

  if (path.resolve(paths.root) === destination) {
    throw new Error("Export destination must be different from the hub root directory.");
  }

  if (fs.existsSync(destination)) {
    const existing = fs.readdirSync(destination);
    if (existing.length > 0 && !options.force) {
      throw new Error(
        `Export destination is not empty: ${destination}. Pass --force to overwrite portable files.`,
      );
    }
  }

  fs.mkdirSync(destination, { recursive: true });
  const copiedFiles: string[] = [];

  for (const fileName of PORTABLE_ROOT_FILES) {
    const src = path.join(paths.root, fileName);
    if (fs.existsSync(src) && fs.statSync(src).isFile()) {
      const dest = path.join(destination, fileName);
      fs.copyFileSync(src, dest);
      copiedFiles.push(fileName);
    }
  }

  const srcGitignore = path.join(paths.root, ".gitignore");
  const destGitignore = path.join(destination, ".gitignore");
  if (fs.existsSync(srcGitignore) && fs.statSync(srcGitignore).isFile()) {
    fs.copyFileSync(srcGitignore, destGitignore);
  } else {
    fs.writeFileSync(destGitignore, HUB_GITIGNORE_CONTENT, "utf8");
  }
  copiedFiles.push(".gitignore");

  for (const dirName of PORTABLE_SUBDIRS) {
    const srcDir = path.join(paths.root, dirName);
    const destDir = path.join(destination, dirName);
    fs.mkdirSync(destDir, { recursive: true });

    if (fs.existsSync(srcDir) && fs.statSync(srcDir).isDirectory()) {
      const relFiles: string[] = [];
      collectFilesRecursive(paths.root, srcDir, relFiles);
      for (const rel of relFiles) {
        const srcFile = path.join(paths.root, rel);
        const destFile = path.join(destination, rel);
        fs.mkdirSync(path.dirname(destFile), { recursive: true });
        fs.copyFileSync(srcFile, destFile);
        copiedFiles.push(rel);
      }
    }
  }

  const shouldUseGit = Boolean(options.git || options.remote);
  let gitInitialized = false;
  let initialCommitCreated = false;

  if (shouldUseGit) {
    const gitResult = configureGitRepo(destination, options.remote);
    gitInitialized = gitResult.gitInitialized;
    initialCommitCreated = gitResult.initialCommitCreated;
  }

  return {
    sourceRoot: paths.root,
    destination,
    copiedFiles,
    gitInitialized,
    initialCommitCreated,
    ...(options.remote !== undefined ? { remote: options.remote } : {}),
  };
}

/**
 * Imports portable hub data (config.yaml, memory/, kb/) from a directory or cloned repo
 * into the local hub without touching machine-local files (local.yaml, state.db*, run/).
 */
export function importHub(options: ImportHubOptions): ImportHubResult {
  const paths = options.paths ?? resolveHubPaths();
  const source = path.resolve(options.source);

  if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
    throw new Error(`Import source directory does not exist: ${source}`);
  }

  if (path.resolve(paths.root) === source) {
    throw new Error("Import source must be different from the hub root directory.");
  }

  const hasAnyPortableEntry =
    PORTABLE_ROOT_FILES.some((f) => fs.existsSync(path.join(source, f))) ||
    PORTABLE_SUBDIRS.some((d) => fs.existsSync(path.join(source, d)));

  if (!hasAnyPortableEntry) {
    throw new Error(
      `Import source does not contain any portable TsuyoiHub data (config.yaml, memory/, kb/): ${source}`,
    );
  }

  // Ensure target hub directory structure and .gitignore exist without overwriting existing files.
  fs.mkdirSync(paths.root, { recursive: true });
  fs.mkdirSync(paths.memoryDir, { recursive: true });
  fs.mkdirSync(paths.kbDir, { recursive: true });
  fs.mkdirSync(paths.secretKbDir, { recursive: true });
  fs.mkdirSync(paths.runtimeDir, { recursive: true });
  fs.mkdirSync(paths.logsDir, { recursive: true });
  fs.mkdirSync(paths.metricsDir, { recursive: true });
  const targetGitignore = path.join(paths.root, ".gitignore");
  if (!fs.existsSync(targetGitignore)) {
    fs.writeFileSync(targetGitignore, HUB_GITIGNORE_CONTENT, "utf8");
  }

  const copiedFiles: string[] = [];
  const skippedFiles: string[] = [];
  const overwrite = Boolean(options.overwrite);

  const copyPortableFile = (relPath: string): void => {
    const srcFile = path.join(source, relPath);
    const destFile = path.join(paths.root, relPath);
    if (fs.existsSync(destFile) && !overwrite) {
      skippedFiles.push(relPath);
      return;
    }
    fs.mkdirSync(path.dirname(destFile), { recursive: true });
    fs.copyFileSync(srcFile, destFile);
    copiedFiles.push(relPath);
  };

  for (const fileName of PORTABLE_ROOT_FILES) {
    const srcFile = path.join(source, fileName);
    if (fs.existsSync(srcFile) && fs.statSync(srcFile).isFile()) {
      copyPortableFile(fileName);
    }
  }

  for (const dirName of PORTABLE_SUBDIRS) {
    const srcDir = path.join(source, dirName);
    if (fs.existsSync(srcDir) && fs.statSync(srcDir).isDirectory()) {
      const relFiles: string[] = [];
      collectFilesRecursive(source, srcDir, relFiles);
      for (const rel of relFiles) {
        copyPortableFile(rel);
      }
    }
  }

  return {
    source,
    targetRoot: paths.root,
    copiedFiles,
    skippedFiles,
  };
}
