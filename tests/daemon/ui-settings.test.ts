import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/index.js";
import { loadEffectiveConfig, resolveHubPaths } from "../../src/config/index.js";
import { DEFAULT_DAEMON_PORT, TsuyoiDaemon } from "../../src/daemon/index.js";

const tempDirs: string[] = [];

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsuyoihub-ui-"));
  tempDirs.push(dir);
  return resolveHubPaths({ env: { TSUYOIHUB_HOME: dir } });
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Management Web UI and App Settings", () => {
  it("uses a high non-regular default port (47891)", () => {
    expect(DEFAULT_DAEMON_PORT).toBe(47891);
    expect(DEFAULT_DAEMON_PORT).toBeGreaterThanOrEqual(40000);
  });

  it("serves the Web UI with HttpOnly SameSite cookie, supports CRUD APIs, and rebinds port live", async () => {
    const paths = createTempPaths();
    const daemon = new TsuyoiDaemon({ paths, host: "127.0.0.1", port: 0 });
    const status = await daemon.start();
    const baseUrl = `http://${status.host}:${status.port}`;

    try {
      // 1. Load Management Web UI and extract session cookie.
      const uiRes = await fetch(`${baseUrl}/`);
      expect(uiRes.status).toBe(200);
      expect(uiRes.headers.get("content-type")).toContain("text/html");
      const html = await uiRes.text();
      expect(html).toContain("TsuyoiHub");
      expect(html).toContain("App Settings");

      const setCookie = uiRes.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("tsuyoi_token=");
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("SameSite=Strict");
      const cookiePair = setCookie.split(";")[0]!;

      // 2. Cross-origin POST with cookie is rejected (CSRF protection).
      const csrfRes = await fetch(`${baseUrl}/api/memory`, {
        method: "POST",
        headers: {
          cookie: cookiePair,
          origin: "http://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: "x", title: "x", content: "x" }),
      });
      expect(csrfRes.status).toBe(401);

      // 3. Same-origin cookie works for Memory CRUD and KB delete/reindex.
      const memCreate = await fetch(`${baseUrl}/api/memory`, {
        method: "POST",
        headers: {
          cookie: cookiePair,
          origin: baseUrl,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: "patterns/testing",
          title: "Testing Pattern",
          scope: "role",
          tags: ["vitest"],
          content: "Write focused unit tests.",
        }),
      });
      expect(memCreate.status).toBe(200);

      const memList = (await (
        await fetch(`${baseUrl}/api/memory`, { headers: { cookie: cookiePair } })
      ).json()) as { entries: Array<{ id: string }> };
      expect(memList.entries.some((e) => e.id === "patterns/testing")).toBe(true);

      const memDel = await fetch(
        `${baseUrl}/api/memory?id=${encodeURIComponent("patterns/testing")}`,
        { method: "DELETE", headers: { cookie: cookiePair, origin: baseUrl } },
      );
      expect(memDel.status).toBe(200);

      // 4. Reject invalid privileged port (< 1024).
      const badPortRes = await fetch(`${baseUrl}/api/settings`, {
        method: "PUT",
        headers: {
          cookie: cookiePair,
          origin: baseUrl,
          "content-type": "application/json",
        },
        body: JSON.stringify({ port: 80 }),
      });
      expect(badPortRes.status).toBe(400);

      // 5. Update port & maxBootstrapChars in App Settings and verify live rebind + persistence.
      const nextPort = await getFreePort();
      const tokenBefore = daemon.token;
      const updateRes = await fetch(`${baseUrl}/api/settings`, {
        method: "PUT",
        headers: {
          cookie: cookiePair,
          origin: baseUrl,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          port: nextPort,
          maxBootstrapChars: 24000,
          applyNow: true,
        }),
      });
      expect(updateRes.status).toBe(200);
      const updateData = (await updateRes.json()) as {
        saved: boolean;
        rebound: boolean;
        redirectUrl: string;
        daemon: { port: number; activePort: number };
        memory: { maxBootstrapChars: number };
      };
      expect(updateData.saved).toBe(true);
      expect(updateData.rebound).toBe(true);
      expect(updateData.daemon.port).toBe(nextPort);
      expect(updateData.daemon.activePort).toBe(nextPort);
      expect(updateData.memory.maxBootstrapChars).toBe(24000);
      expect(updateData.redirectUrl).toBe(`http://127.0.0.1:${nextPort}/`);

      // Verify server is now responding on the new port!
      const newHealth = (await (
        await fetch(`http://127.0.0.1:${nextPort}/health`)
      ).json()) as { ok: boolean; port: number };
      expect(newHealth.ok).toBe(true);
      expect(newHealth.port).toBe(nextPort);

      // Verify persisted config on disk kept the same token and updated port.
      const reloaded = loadEffectiveConfig(paths);
      expect(reloaded.local.daemon.port).toBe(nextPort);
      expect(reloaded.local.daemon.token).toBe(tokenBefore);
      expect(reloaded.portable.memory?.maxBootstrapChars).toBe(24000);
    } finally {
      await daemon.stop();
    }
  });

  it("supports viewing and changing server port via CLI `tsuyoi settings`", async () => {
    const paths = createTempPaths();
    const out: string[] = [];
    const err: string[] = [];
    const io = {
      stdout: (m: string) => out.push(m),
      stderr: (m: string) => err.push(m),
    };

    const setCode = await runCli(["settings", "set-port", "49210"], {
      io,
      env: { TSUYOIHUB_HOME: paths.root },
    });
    expect(setCode).toBe(0);
    expect(err).toEqual([]);
    expect(out.join("\n")).toContain("49210");

    out.length = 0;
    const showCode = await runCli(["settings"], {
      io,
      env: { TSUYOIHUB_HOME: paths.root },
    });
    expect(showCode).toBe(0);
    const parsed = JSON.parse(out.join("\n")) as { daemon: { port: number } };
    expect(parsed.daemon.port).toBe(49210);
  });
});
