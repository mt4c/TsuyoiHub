#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveHubPaths } from "../config/index.js";

export const CLI_NAME = "tsuyoi";
export const CLI_VERSION = "0.1.0";

export interface CliIo {
  readonly stdout: (message: string) => void;
  readonly stderr: (message: string) => void;
}

export interface RunCliOptions {
  readonly io?: CliIo;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}

function formatHelp(): string {
  return [
    `${CLI_NAME} v${CLI_VERSION} — TsuyoiHub local AI agent hub`,
    "",
    "Usage:",
    `  ${CLI_NAME} <command> [options]`,
    "",
    "Commands:",
    "  paths       Show resolved local storage paths (~/.tsuyoihub)",
    "  help        Show this help message",
    "",
    "Options:",
    "  -h, --help     Show help",
    "  -v, --version  Show version",
  ].join("\n");
}

export function runCli(argv: readonly string[], options: RunCliOptions = {}): number {
  const io: CliIo = options.io ?? {
    stdout: (msg) => process.stdout.write(`${msg}\n`),
    stderr: (msg) => process.stderr.write(`${msg}\n`),
  };

  const [command] = argv;

  if (!command || command === "help" || command === "-h" || command === "--help") {
    io.stdout(formatHelp());
    return 0;
  }

  if (command === "-v" || command === "--version" || command === "version") {
    io.stdout(CLI_VERSION);
    return 0;
  }

  if (command === "paths") {
    const paths = resolveHubPaths({
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    });
    io.stdout(JSON.stringify(paths, null, 2));
    return 0;
  }

  io.stderr(`Unknown command: ${command}\nRun "${CLI_NAME} --help" for usage.`);
  return 1;
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  process.exitCode = runCli(process.argv.slice(2));
}
