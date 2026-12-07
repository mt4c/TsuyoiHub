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
  it("prints help text for --help", async () => {
    const { io, stdout, stderr } = createTestIo();
    const code = await runCli(["--help"], { io });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    expect(stdout.join("\n")).toContain("Usage:");
    expect(stdout.join("\n")).toContain("tsuyoi");
  });

  it("prints version for --version", async () => {
    const { io, stdout, stderr } = createTestIo();
    const code = await runCli(["--version"], { io });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    expect(stdout).toEqual([CLI_VERSION]);
  });

  it("prints resolved storage paths as JSON for paths command", async () => {
    const { io, stdout, stderr } = createTestIo();
    const customHome = path.resolve("test-tsuyoihub-home");
    const code = await runCli(["paths"], {
      io,
      env: { TSUYOIHUB_HOME: customHome },
    });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    const parsed = JSON.parse(stdout.join("\n")) as { root: string; dbPath: string };
    expect(parsed.root).toBe(customHome);
    expect(parsed.dbPath).toBe(path.join(customHome, "state.db"));
  });

  it("supports init --git, export, and import end-to-end via CLI", async () => {
    const base = createTempDir("tsuyoi-cli-");
    const hubA = path.join(base, "hub-a");
    const exportDir = path.join(base, "backup");
    const hubB = path.join(base, "hub-b");

    const initIo = createTestIo();
    expect(await runCli(["init", "--git"], { io: initIo.io, env: { TSUYOIHUB_HOME: hubA } })).toBe(0);
    expect(initIo.stderr).toEqual([]);
    expect(fs.existsSync(path.join(hubA, ".git"))).toBe(true);

    fs.writeFileSync(path.join(hubA, "kb", "cli-note.md"), "# CLI Note\n", "utf8");

    const exportIo = createTestIo();
    expect(await runCli(["export", exportDir], { io: exportIo.io, env: { TSUYOIHUB_HOME: hubA } })).toBe(0);
    expect(exportIo.stderr).toEqual([]);
    expect(fs.existsSync(path.join(exportDir, "kb", "cli-note.md"))).toBe(true);

    const importIo = createTestIo();
    expect(await runCli(["import", exportDir], { io: importIo.io, env: { TSUYOIHUB_HOME: hubB } })).toBe(0);
    expect(importIo.stderr).toEqual([]);
    expect(fs.existsSync(path.join(hubB, "kb", "cli-note.md"))).toBe(true);
  });

  it("supports link-agent, memory init, kb upsert/search, and bus workflows via CLI", async () => {
    const base = createTempDir("tsuyoi-cli-full-");
    const hubDir = path.join(base, "hub");
    const projectDir = path.join(base, "project");
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { TSUYOIHUB_HOME: hubDir };

    // link-agent creates and is idempotent
    const link1 = createTestIo();
    expect(await runCli(["link-agent", "copilot"], { io: link1.io, cwd: projectDir, env })).toBe(0);
    const copilotFile = path.join(projectDir, ".github", "copilot-instructions.md");
    expect(fs.existsSync(copilotFile)).toBe(true);
    expect(fs.readFileSync(copilotFile, "utf8")).toContain("memory_bootstrap");

    const link2 = createTestIo();
    expect(await runCli(["link-agent", "copilot"], { io: link2.io, cwd: projectDir, env })).toBe(0);
    expect(JSON.parse(link2.stdout.join("\n"))).toMatchObject({ action: "unchanged" });

    // kb upsert & search
    const kbUpsert = createTestIo();
    expect(
      await runCli(
        ["kb", "upsert", "--title", "CLI Search Tip", "--content", "FTS5 makes search fast", "--tag", "fts"],
        { io: kbUpsert.io, env },
      ),
    ).toBe(0);

    const kbSearch = createTestIo();
    expect(await runCli(["kb", "search", "FTS5", "--tag", "fts"], { io: kbSearch.io, env })).toBe(0);
    const searchData = JSON.parse(kbSearch.stdout.join("\n")) as { results: Array<{ entry: { title: string } }> };
    expect(searchData.results[0]?.entry.title).toBe("CLI Search Tip");

    // memory init includes KB tag in progressive disclosure index
    const memInit = createTestIo();
    expect(await runCli(["memory", "init"], { io: memInit.io, env })).toBe(0);
    expect(memInit.stdout.join("\n")).toContain("Global Rules");
    expect(memInit.stdout.join("\n")).toContain("fts");

    // bus send & poll
    const sendIo = createTestIo();
    expect(
      await runCli(
        ["bus", "send", "--topic", "sync", "--from", "a1", "--to", "a2", "--payload", "{\"ok\":true}"],
        { io: sendIo.io, env },
      ),
    ).toBe(0);
    const pollIo = createTestIo();
    expect(await runCli(["bus", "poll", "--agent", "a2", "--topic", "sync", "--ack"], { io: pollIo.io, env })).toBe(0);
    const polled = JSON.parse(pollIo.stdout.join("\n")) as { messages: Array<{ payload: { ok: boolean } }> };
    expect(polled.messages[0]?.payload).toEqual({ ok: true });
  });

  it("returns exit code 1 for unknown commands and missing arguments", async () => {
    const unknownIo = createTestIo();
    expect(await runCli(["unknown-cmd"], { io: unknownIo.io })).toBe(1);
    expect(unknownIo.stdout).toEqual([]);
    expect(unknownIo.stderr.join("\n")).toContain("Unknown command: unknown-cmd");

    const missingDestIo = createTestIo();
    expect(await runCli(["export"], { io: missingDestIo.io })).toBe(1);
    expect(missingDestIo.stderr.join("\n")).toContain("Missing destination path");
  });
});
