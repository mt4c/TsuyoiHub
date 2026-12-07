import type { HubPaths } from "../config/index.js";

export interface DaemonOptions {
  readonly paths: HubPaths;
  readonly host?: string;
  readonly port?: number;
}

export interface DaemonStatus {
  readonly running: boolean;
  readonly host: string;
  readonly port: number;
  readonly pid?: number;
}

/**
 * Local background daemon hosting the TsuyoiHub HTTP/MCP endpoints and service bus.
 */
export interface HubDaemon {
  start(): Promise<DaemonStatus>;
  stop(): Promise<void>;
  status(): Promise<DaemonStatus>;
}

export const DEFAULT_DAEMON_HOST = "127.0.0.1";
export const DEFAULT_DAEMON_PORT = 47891;

export { TsuyoiDaemon } from "./server.js";
