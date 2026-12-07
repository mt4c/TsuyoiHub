import { resolveHubPaths } from "../config/index.js";
import type { McpServerOptions } from "./index.js";

/**
 * Builds default options for the MCP stdio shim connecting stdio clients to the local daemon.
 */
export function createStdioShimOptions(daemonUrl?: string): McpServerOptions {
  return {
    transport: "stdio",
    paths: resolveHubPaths(),
    ...(daemonUrl !== undefined ? { daemonUrl } : {}),
  };
}
