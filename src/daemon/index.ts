import type { HubPaths } from "../config/index.js";
import type { SystemTrayOptions, TrayController } from "../tray/index.js";

export interface DaemonOptions {
  readonly paths: HubPaths;
  readonly host?: string;
  readonly port?: number;
  /** Show a system tray icon while the daemon is running. */
  readonly tray?: boolean;
  /** Optional callback invoked when the user chooses "Stop TsuyoiHub" from the tray menu. */
  readonly onQuitRequested?: () => void;
  /** Optional factory override for creating the tray controller (useful for testing). */
  readonly trayFactory?: (options: SystemTrayOptions) => TrayController;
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
