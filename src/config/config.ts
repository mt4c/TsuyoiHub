import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { DEFAULT_DAEMON_HOST, DEFAULT_DAEMON_PORT } from "../daemon/index.js";
import type { HubPaths } from "./paths.js";

export interface PortableHubConfig {
  readonly version: number;
  readonly memory?: {
    readonly maxBootstrapChars?: number;
  };
}

export interface LocalHubConfig {
  readonly daemon: {
    readonly host: string;
    readonly port: number;
    readonly token: string;
  };
}

export interface EffectiveHubConfig {
  readonly portable: PortableHubConfig;
  readonly local: LocalHubConfig;
}

const DEFAULT_PORTABLE_CONFIG: PortableHubConfig = {
  version: 1,
  memory: {
    maxBootstrapChars: 16_000,
  },
};

function readYamlObject(filePath: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed: unknown = YAML.parse(raw);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export function loadPortableConfig(paths: HubPaths): PortableHubConfig {
  const raw = readYamlObject(paths.configPath);
  const version = typeof raw["version"] === "number" ? raw["version"] : DEFAULT_PORTABLE_CONFIG.version;
  const rawMemory = raw["memory"];
  const maxBootstrapChars =
    rawMemory &&
    typeof rawMemory === "object" &&
    typeof (rawMemory as Record<string, unknown>)["maxBootstrapChars"] === "number"
      ? ((rawMemory as Record<string, unknown>)["maxBootstrapChars"] as number)
      : DEFAULT_PORTABLE_CONFIG.memory?.maxBootstrapChars;

  return {
    version,
    ...(maxBootstrapChars !== undefined ? { memory: { maxBootstrapChars } } : {}),
  };
}

export const MIN_USER_PORT = 1024;
export const MAX_USER_PORT = 65535;

export function validatePort(port: number): number {
  if (!Number.isInteger(port) || port < MIN_USER_PORT || port > MAX_USER_PORT) {
    throw new Error(`Port must be an integer between ${MIN_USER_PORT} and ${MAX_USER_PORT}.`);
  }
  return port;
}

export interface LocalConfigUpdate {
  readonly host?: string;
  readonly port?: number;
}

export interface PortableConfigUpdate {
  readonly maxBootstrapChars?: number;
}

function writeLocalConfigFile(filePath: string, localConfig: LocalHubConfig): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const header =
    "# Machine-local TsuyoiHub settings and daemon bearer token (gitignored)\n";
  fs.writeFileSync(filePath, `${header}${YAML.stringify(localConfig)}`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

/**
 * Loads machine-local configuration (`local.yaml`), generating and persisting
 * a random bearer token if one does not exist yet.
 */
export function ensureLocalConfig(paths: HubPaths): LocalHubConfig {
  const raw = readYamlObject(paths.localConfigPath);
  const rawDaemon =
    raw["daemon"] && typeof raw["daemon"] === "object"
      ? (raw["daemon"] as Record<string, unknown>)
      : {};

  const host =
    typeof rawDaemon["host"] === "string" && rawDaemon["host"].trim().length > 0
      ? rawDaemon["host"].trim()
      : DEFAULT_DAEMON_HOST;
  const port =
    typeof rawDaemon["port"] === "number" &&
    Number.isInteger(rawDaemon["port"]) &&
    rawDaemon["port"] >= MIN_USER_PORT &&
    rawDaemon["port"] <= MAX_USER_PORT
      ? rawDaemon["port"]
      : DEFAULT_DAEMON_PORT;
  const existingToken =
    typeof rawDaemon["token"] === "string" && rawDaemon["token"].trim().length > 0
      ? rawDaemon["token"].trim()
      : undefined;

  const token = existingToken ?? crypto.randomBytes(32).toString("hex");
  const localConfig: LocalHubConfig = {
    daemon: { host, port, token },
  };

  if (!existingToken || !fs.existsSync(paths.localConfigPath)) {
    writeLocalConfigFile(paths.localConfigPath, localConfig);
  }

  return localConfig;
}

/**
 * Updates machine-local daemon settings (`local.yaml`), preserving the existing bearer token.
 */
export function saveLocalConfig(paths: HubPaths, update: LocalConfigUpdate): LocalHubConfig {
  const current = ensureLocalConfig(paths);
  const nextHost =
    update.host !== undefined && update.host.trim().length > 0
      ? update.host.trim()
      : current.daemon.host;
  const nextPort =
    update.port !== undefined ? validatePort(update.port) : current.daemon.port;

  const next: LocalHubConfig = {
    daemon: {
      host: nextHost,
      port: nextPort,
      token: current.daemon.token,
    },
  };
  writeLocalConfigFile(paths.localConfigPath, next);
  return next;
}

/**
 * Updates portable hub settings (`config.yaml`).
 */
export function savePortableConfig(
  paths: HubPaths,
  update: PortableConfigUpdate,
): PortableHubConfig {
  const current = loadPortableConfig(paths);
  const nextMaxChars =
    update.maxBootstrapChars !== undefined
      ? update.maxBootstrapChars
      : current.memory?.maxBootstrapChars;

  if (
    nextMaxChars !== undefined &&
    (!Number.isInteger(nextMaxChars) || nextMaxChars < 500 || nextMaxChars > 200_000)
  ) {
    throw new Error("maxBootstrapChars must be an integer between 500 and 200000.");
  }

  const next: PortableHubConfig = {
    version: current.version,
    ...(nextMaxChars !== undefined ? { memory: { maxBootstrapChars: nextMaxChars } } : {}),
  };

  fs.mkdirSync(path.dirname(paths.configPath), { recursive: true });
  const header = "# TsuyoiHub portable configuration (safe to commit to Git)\n";
  fs.writeFileSync(paths.configPath, `${header}${YAML.stringify(next)}`, "utf8");
  return next;
}

export function loadEffectiveConfig(paths: HubPaths): EffectiveHubConfig {
  return {
    portable: loadPortableConfig(paths),
    local: ensureLocalConfig(paths),
  };
}
