import type { HubPaths } from "../config/index.js";

export type McpTransportKind = "streamable-http" | "stdio";

export interface McpServerOptions {
  readonly transport: McpTransportKind;
  readonly paths: HubPaths;
  readonly daemonUrl?: string;
}

export interface McpServerHandle {
  readonly transport: McpTransportKind;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export {
  MCP_SERVER_INSTRUCTIONS,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  createTsuyoiMcpServer,
} from "./server.js";
export { createStdioMcpServer, createStdioShimOptions } from "./stdio.js";
