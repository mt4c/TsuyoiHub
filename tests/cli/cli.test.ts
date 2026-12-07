import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLI_VERSION, runCli } from "../../src/cli/index.js";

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
    expect(parsed.dbPath).toBe(path.join(customHome, "tsuyoihub.db"));
  });

  it("returns exit code 1 for unknown commands", () => {
    const { io, stdout, stderr } = createTestIo();
    const code = runCli(["unknown-cmd"], { io });

    expect(code).toBe(1);
    expect(stdout).toEqual([]);
    expect(stderr.join("\n")).toContain("Unknown command: unknown-cmd");
  });
});
