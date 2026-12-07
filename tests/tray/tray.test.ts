import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/index.js";
import { TsuyoiDaemon } from "../../src/daemon/index.js";
import {
  SystemTrayController,
  buildWindowsTrayScript,
  formatTrayTooltip,
  parseTrayActionLine,
  type TrayController,
} from "../../src/tray/index.js";

const tempDirs: string[] = [];

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsuyoihub-tray-"));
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

describe("System Tray", () => {
  it("builds Windows NotifyIcon script with left-click open_ui and right-click Open Web UI menu", () => {
    const script = buildWindowsTrayScript("TsuyoiHub (127.0.0.1:47891)");
    expect(script).toContain("System.Windows.Forms.NotifyIcon");
    expect(script).toContain("System.Windows.Forms.ContextMenuStrip");
    expect(script).toContain("'Open Web UI'");
    expect(script).toContain("'App Settings'");
    expect(script).toContain("'Stop TsuyoiHub'");
    expect(script).toContain("[System.Windows.Forms.MouseButtons]::Left");
    expect(script).toContain("Emit-Action 'open_ui'");
  });

  it("dispatches left-click, menu actions, and updated URLs in SystemTrayController", () => {
    const opened: string[] = [];
    let quitCount = 0;

    const controller = new SystemTrayController({
      url: "http://127.0.0.1:47891/",
      platform: "linux",
      onOpenUrl: (url) => opened.push(url),
      onQuit: () => {
        quitCount += 1;
      },
    });

    expect(controller.supported).toBe(false);
    expect(formatTrayTooltip("http://127.0.0.1:47891/")).toBe("TsuyoiHub (127.0.0.1:47891)");
    expect(parseTrayActionLine('{"action":"open_ui"}')).toBe("open_ui");
    expect(parseTrayActionLine('{"action":"quit"}')).toBe("quit");
    expect(parseTrayActionLine("not json")).toBeUndefined();

    controller.handleAction("open_ui");
    controller.handleAction("open_settings");
    controller.updateUrl("http://127.0.0.1:49500/");
    controller.handleAction("open_ui");
    controller.handleAction("quit");

    expect(opened).toEqual([
      "http://127.0.0.1:47891/",
      "http://127.0.0.1:47891/#settings",
      "http://127.0.0.1:49500/",
    ]);
    expect(quitCount).toBe(1);
  });

  it("starts, updates URL on live port rebind, and stops tray with TsuyoiDaemon", async () => {
    const paths = createTempPaths();
    const events: string[] = [];
    let activeUrl = "";

    const fakeTrayFactory = (opts: { url: string; onQuit?: () => void }): TrayController => {
      activeUrl = opts.url;
      let running = false;
      return {
        supported: true,
        get active() {
          return running;
        },
        async start() {
          running = true;
          events.push(`start:${activeUrl}`);
        },
        updateUrl(url: string) {
          activeUrl = url;
          events.push(`update:${url}`);
        },
        async stop() {
          running = false;
          events.push("stop");
        },
      };
    };

    const daemon = new TsuyoiDaemon({
      paths,
      host: "127.0.0.1",
      port: 0,
      tray: true,
      trayFactory: fakeTrayFactory,
    });

    const status = await daemon.start();
    const initialUrl = `http://${status.host}:${status.port}/`;
    expect(events).toEqual([`start:${initialUrl}`]);

    try {
      const nextPort = await getFreePort();
      const res = await fetch(`${initialUrl}api/settings`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${daemon.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ port: nextPort, applyNow: true }),
      });
      expect(res.status).toBe(200);
      expect(events).toContain(`update:http://127.0.0.1:${nextPort}/`);
    } finally {
      await daemon.stop();
    }

    expect(events[events.length - 1]).toBe("stop");
  });
});
