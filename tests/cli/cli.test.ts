import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CLI_VERSION, runCli } from "../../src/cli/index.js";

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

function createTestIo() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (msg: string) => stdout.push(msg),
      stderr: (msg: string) => stderr.push(msg),
    },
  };
}

describe("tsuyoi CLI", () => {
  it("prints help text for --help", () => {
    const { io, stdout, stderr } = createTestIo();
    const code = runCli(["--help"], { io });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    expect(stdout.join("\n")).toContain("Usage:");
    expect(stdout.join("\n")).toContain("tsuyoi");
  });

  it("prints version for --version", () => {
    const { io, stdout, stderr } = createTestIo();
    const code = runCli(["--version"], { io });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    expect(stdout).toEqual([CLI_VERSION]);
  });

  it("prints resolved storage paths as JSON for paths command", () => {
    const { io, stdout, stderr } = createTestIo();
    const customHome = path.resolve("test-tsuyoihub-home");
    const code = runCli(["paths"], {
      io,
      env: { TSUYOIHUB_HOME: customHome },
    });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    const parsed = JSON.parse(stdout.join("\n")) as { root: string; dbPath: string };
    expect(parsed.root).toBe(customHome);
    expect(parsed.dbPath).toBe(path.join(customHome, "state.db"));
  });

  it("supports init --git, export, and import end-to-end via CLI", () => {
    const base = createTempDir("tsuyoi-cli-");
    const hubA = path.join(base, "hub-a");
    const exportDir = path.join(base, "backup");
    const hubB = path.join(base, "hub-b");

    const initIo = createTestIo();
    expect(runCli(["init", "--git"], { io: initIo.io, env: { TSUYOIHUB_HOME: hubA } })).toBe(0);
    expect(initIo.stderr).toEqual([]);
    expect(fs.existsSync(path.join(hubA, ".git"))).toBe(true);

    fs.writeFileSync(path.join(hubA, "kb", "cli-note.md"), "# CLI Note\n", "utf8");

    const exportIo = createTestIo();
    expect(runCli(["export", exportDir], { io: exportIo.io, env: { TSUYOIHUB_HOME: hubA } })).toBe(0);
    expect(exportIo.stderr).toEqual([]);
    expect(fs.existsSync(path.join(exportDir, "kb", "cli-note.md"))).toBe(true);

    const importIo = createTestIo();
    expect(runCli(["import", exportDir], { io: importIo.io, env: { TSUYOIHUB_HOME: hubB } })).toBe(0);
    expect(importIo.stderr).toEqual([]);
    expect(fs.existsSync(path.join(hubB, "kb", "cli-note.md"))).toBe(true);
  });

  it("returns exit code 1 for unknown commands and missing arguments", () => {
    const unknownIo = createTestIo();
    expect(runCli(["unknown-cmd"], { io: unknownIo.io })).toBe(1);
    expect(unknownIo.stdout).toEqual([]);
    expect(unknownIo.stderr.join("\n")).toContain("Unknown command: unknown-cmd");

    const missingDestIo = createTestIo();
    expect(runCli(["export"], { io: missingDestIo.io })).toBe(1);
    expect(missingDestIo.stderr.join("\n")).toContain("Missing destination path");
  });
});
