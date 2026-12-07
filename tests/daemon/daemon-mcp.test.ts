import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/index.js";
import { TsuyoiDaemon } from "../../src/daemon/index.js";
import { MCP_SERVER_INSTRUCTIONS } from "../../src/mcp/index.js";

const tempDirs: string[] = [];

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsuyoi-daemon-"));
  tempDirs.push(dir);
  return resolveHubPaths({ env: { TSUYOIHUB_HOME: dir } });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("TsuyoiDaemon HTTP, Auth, and MCP Streamable HTTP", () => {
  it("enforces bearer auth and serves REST + MCP tools and resources", async () => {
    const paths = createTempPaths();
    const daemon = new TsuyoiDaemon({ paths, host: "127.0.0.1", port: 0 });
    const status = await daemon.start();
    const baseUrl = `http://${status.host}:${status.port}`;
    const authHeaders = {
      authorization: `Bearer ${daemon.token}`,
      "content-type": "application/json",
    };

    try {
      // /health is unauthenticated
      const healthRes = await fetch(`${baseUrl}/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { ok: boolean; port: number };
      expect(health.ok).toBe(true);
      expect(health.port).toBe(status.port);

      // /api/* requires bearer token
      const unauthRes = await fetch(`${baseUrl}/api/memory/bootstrap`);
      expect(unauthRes.status).toBe(401);

      // Upsert KB entry via REST
      const upsertRes = await fetch(`${baseUrl}/api/kb/upsert`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          id: "daemon-tip",
          title: "Daemon Tip",
          content: "Use local.yaml for bearer tokens.",
          tags: ["daemon"],
        }),
      });
      expect(upsertRes.status).toBe(200);

      // Search KB via REST
      const searchRes = await fetch(`${baseUrl}/api/kb/search?q=bearer`, {
        headers: { authorization: `Bearer ${daemon.token}` },
      });
      expect(searchRes.status).toBe(200);
      const searchBody = (await searchRes.json()) as { results: Array<{ entry: { id: string } }> };
      expect(searchBody.results[0]?.entry.id).toBe("daemon-tip");

      // MCP Streamable HTTP: initialize
      const mcpHeaders = {
        ...authHeaders,
        accept: "application/json, text/event-stream",
      };
      const initRes = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: mcpHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "test-client", version: "1.0.0" },
          },
        }),
      });
      expect(initRes.status).toBe(200);
      const initText = await initRes.text();
      expect(initText).toContain(MCP_SERVER_INSTRUCTIONS.slice(0, 40));

      // MCP Streamable HTTP: tools/list
      const toolsRes = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: mcpHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      });
      expect(toolsRes.status).toBe(200);
      const toolsText = await toolsRes.text();
      expect(toolsText).toContain("memory_bootstrap");
      expect(toolsText).toContain("kb_search");
      expect(toolsText).toContain("bus_task_complete");

      // MCP Streamable HTTP: resources/read for tsuyoi://kb/daemon-tip
      const readRes = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: mcpHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "resources/read",
          params: { uri: "tsuyoi://kb/daemon-tip" },
        }),
      });
      expect(readRes.status).toBe(200);
      const readText = await readRes.text();
      expect(readText).toContain("Use local.yaml for bearer tokens.");
    } finally {
      await daemon.stop();
    }
  });
});
