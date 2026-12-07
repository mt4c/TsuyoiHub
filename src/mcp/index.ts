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
