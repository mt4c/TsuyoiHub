import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolveHubPaths, type HubPaths } from "../config/index.js";
import { TsuyoiHubRuntime } from "../runtime.js";
import type { McpServerHandle, McpServerOptions } from "./index.js";
import { createTsuyoiMcpServer } from "./server.js";

/**
 * Builds default options for the MCP stdio shim connecting stdio clients to the local hub.
 */
export function createStdioShimOptions(daemonUrl?: string): McpServerOptions {
  return {
    transport: "stdio",
    paths: resolveHubPaths(),
    ...(daemonUrl !== undefined ? { daemonUrl } : {}),
  };
}

/**
 * Creates a stdio MCP server handle backed by TsuyoiHubRuntime.
 */
export function createStdioMcpServer(paths?: HubPaths): McpServerHandle {
  const runtime = new TsuyoiHubRuntime({ ...(paths ? { paths } : {}) });
  let transport: StdioServerTransport | undefined;

  return {
    transport: "stdio",
    async start(): Promise<void> {
      await runtime.open();
      const mcpServer = createTsuyoiMcpServer(runtime);
      transport = new StdioServerTransport();
      await mcpServer.connect(transport);
    },
    async stop(): Promise<void> {
      if (transport) {
        await transport.close();
        transport = undefined;
      }
      await runtime.close();
    },
  };
}
