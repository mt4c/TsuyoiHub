import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/index.js";
import { exportHub, importHub, initHub } from "../../src/storage/index.js";

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("portable hub storage", () => {
  it("initializes hub directory as a Git repo and ignores machine-local files", () => {
    const root = path.join(createTempDir("tsuyoi-init-"), ".tsuyoihub");
    const paths = resolveHubPaths({ env: { TSUYOIHUB_HOME: root } });

    const result = initHub({
      paths,
      git: true,
      remote: "https://example.com/user/my-tsuyoihub.git",
    });

    expect(result.gitInitialized).toBe(true);
    expect(result.initialCommitCreated).toBe(true);
    expect(result.remote).toBe("https://example.com/user/my-tsuyoihub.git");
    expect(fs.existsSync(path.join(root, ".git"))).toBe(true);
    expect(fs.existsSync(path.join(root, ".gitignore"))).toBe(true);
    expect(fs.existsSync(paths.configPath)).toBe(true);
    expect(fs.existsSync(path.join(paths.memoryDir, "global.md"))).toBe(true);

    // Machine-local files must stay untracked / ignored by Git.
    fs.writeFileSync(paths.localConfigPath, "token: secret\n", "utf8");
    fs.writeFileSync(paths.dbPath, "sqlite-bytes", "utf8");
    fs.writeFileSync(path.join(paths.runtimeDir, "daemon.pid"), "1234", "utf8");

    const status = execFileSync("git", ["status", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    expect(status).toBe("");

    const originUrl = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    expect(originUrl).toBe("https://example.com/user/my-tsuyoihub.git");

    // Re-running init is non-destructive.
    fs.writeFileSync(path.join(paths.memoryDir, "global.md"), "# Custom Global\n", "utf8");
    const second = initHub({ paths });
    expect(second.createdFiles).toEqual([]);
    expect(fs.readFileSync(path.join(paths.memoryDir, "global.md"), "utf8")).toBe("# Custom Global\n");
  });

  it("exports only portable data and optionally initializes destination as a Git repo", () => {
    const base = createTempDir("tsuyoi-export-");
    const hubRoot = path.join(base, "hub");
    const exportDir = path.join(base, "exported");
    const paths = resolveHubPaths({ env: { TSUYOIHUB_HOME: hubRoot } });

    initHub({ paths, git: true });
    fs.writeFileSync(path.join(paths.kbDir, "tip.md"), "# Tip\n", "utf8");
    fs.writeFileSync(path.join(paths.memoryDir, "patterns", "review.md"), "# Review\n", "utf8");
    // Machine-local files that must NOT be exported:
    fs.writeFileSync(paths.localConfigPath, "token: top-secret\n", "utf8");
    fs.writeFileSync(paths.dbPath, "sqlite-data", "utf8");
    fs.writeFileSync(path.join(paths.runtimeDir, "daemon.pid"), "9999", "utf8");

    const exported = exportHub({ paths, destination: exportDir, git: true });

    expect(exported.gitInitialized).toBe(true);
    expect(exported.initialCommitCreated).toBe(true);
    expect(fs.existsSync(path.join(exportDir, "config.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(exportDir, ".gitignore"))).toBe(true);
    expect(fs.existsSync(path.join(exportDir, "kb", "tip.md"))).toBe(true);
    expect(fs.existsSync(path.join(exportDir, "memory", "patterns", "review.md"))).toBe(true);
    expect(fs.existsSync(path.join(exportDir, "local.yaml"))).toBe(false);
    expect(fs.existsSync(path.join(exportDir, "state.db"))).toBe(false);
    expect(fs.existsSync(path.join(exportDir, "run"))).toBe(false);

    // Refuses non-empty destination without force.
    expect(() => exportHub({ paths, destination: exportDir })).toThrow(/not empty/i);
  });

  it("imports portable data without overwriting existing files unless overwrite is set and preserves local state", () => {
    const base = createTempDir("tsuyoi-import-");
    const sourceHub = path.join(base, "source");
    const targetHub = path.join(base, "target");
    const sourcePaths = resolveHubPaths({ env: { TSUYOIHUB_HOME: sourceHub } });
    const targetPaths = resolveHubPaths({ env: { TSUYOIHUB_HOME: targetHub } });

    initHub({ paths: sourcePaths });
    fs.writeFileSync(path.join(sourcePaths.memoryDir, "global.md"), "# From Machine A\n", "utf8");
    fs.writeFileSync(path.join(sourcePaths.kbDir, "note.md"), "# Note A\n", "utf8");
    fs.writeFileSync(sourcePaths.localConfigPath, "token: machine-a\n", "utf8");

    initHub({ paths: targetPaths });
    fs.writeFileSync(path.join(targetPaths.memoryDir, "global.md"), "# Local Machine B\n", "utf8");
    fs.writeFileSync(targetPaths.localConfigPath, "token: machine-b\n", "utf8");

    const firstImport = importHub({ source: sourceHub, paths: targetPaths });
    expect(firstImport.copiedFiles).toContain(path.join("kb", "note.md"));
    expect(firstImport.skippedFiles).toContain(path.join("memory", "global.md"));
    expect(fs.readFileSync(path.join(targetPaths.memoryDir, "global.md"), "utf8")).toBe("# Local Machine B\n");
    expect(fs.readFileSync(targetPaths.localConfigPath, "utf8")).toBe("token: machine-b\n");

    const secondImport = importHub({ source: sourceHub, paths: targetPaths, overwrite: true });
    expect(secondImport.copiedFiles).toContain(path.join("memory", "global.md"));
    expect(fs.readFileSync(path.join(targetPaths.memoryDir, "global.md"), "utf8")).toBe("# From Machine A\n");
    expect(fs.readFileSync(targetPaths.localConfigPath, "utf8")).toBe("token: machine-b\n");
  });
});
