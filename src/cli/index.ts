#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveHubPaths } from "../config/index.js";
import { exportHub, importHub, initHub } from "../storage/index.js";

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
    "  init [--git] [--remote <url>]                 Initialize ~/.tsuyoihub (optionally as a Git repo)",
    "  export <dest> [--git] [--remote <url>] [--force]  Export portable data (config, memory, kb)",
    "  import <source> [--overwrite]                 Import portable data into ~/.tsuyoihub",
    "  paths                                         Show resolved local storage paths (~/.tsuyoihub)",
    "  help                                          Show this help message",
    "",
    "Options:",
    "  -h, --help     Show help",
    "  -v, --version  Show version",
  ].join("\n");
}

function parseRemoteArg(args: readonly string[], index: number): { value: string; nextIndex: number } {
  const value = args[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error("Missing value for --remote");
  }
  return { value, nextIndex: index + 1 };
}

export function runCli(argv: readonly string[], options: RunCliOptions = {}): number {
  const io: CliIo = options.io ?? {
    stdout: (msg) => process.stdout.write(`${msg}\n`),
    stderr: (msg) => process.stderr.write(`${msg}\n`),
  };

  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "-h" || command === "--help") {
    io.stdout(formatHelp());
    return 0;
  }

  if (command === "-v" || command === "--version" || command === "version") {
    io.stdout(CLI_VERSION);
    return 0;
  }

  const paths = resolveHubPaths({
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
  });

  if (command === "paths") {
    io.stdout(JSON.stringify(paths, null, 2));
    return 0;
  }

  try {
    if (command === "init") {
      let git = false;
      let remote: string | undefined;

      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!;
        if (arg === "--git") {
          git = true;
        } else if (arg === "--remote") {
          const parsed = parseRemoteArg(rest, i);
          remote = parsed.value;
          i = parsed.nextIndex;
        } else {
          throw new Error(`Unknown option for init: ${arg}`);
        }
      }

      const result = initHub({
        paths,
        git,
        ...(remote !== undefined ? { remote } : {}),
      });
      io.stdout(JSON.stringify(result, null, 2));
      return 0;
    }

    if (command === "export") {
      let destination: string | undefined;
      let git = false;
      let force = false;
      let remote: string | undefined;

      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!;
        if (arg === "--git") {
          git = true;
        } else if (arg === "--force") {
          force = true;
        } else if (arg === "--remote") {
          const parsed = parseRemoteArg(rest, i);
          remote = parsed.value;
          i = parsed.nextIndex;
        } else if (arg.startsWith("-")) {
          throw new Error(`Unknown option for export: ${arg}`);
        } else if (destination === undefined) {
          destination = arg;
        } else {
          throw new Error(`Unexpected argument for export: ${arg}`);
        }
      }

      if (!destination) {
        throw new Error(`Missing destination path. Usage: ${CLI_NAME} export <dest> [--git] [--remote <url>] [--force]`);
      }

      const result = exportHub({
        destination,
        paths,
        force,
        git,
        ...(remote !== undefined ? { remote } : {}),
      });
      io.stdout(JSON.stringify(result, null, 2));
      return 0;
    }

    if (command === "import") {
      let source: string | undefined;
      let overwrite = false;

      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!;
        if (arg === "--overwrite") {
          overwrite = true;
        } else if (arg.startsWith("-")) {
          throw new Error(`Unknown option for import: ${arg}`);
        } else if (source === undefined) {
          source = arg;
        } else {
          throw new Error(`Unexpected argument for import: ${arg}`);
        }
      }

      if (!source) {
        throw new Error(`Missing source path. Usage: ${CLI_NAME} import <source> [--overwrite]`);
      }

      const result = importHub({
        source,
        paths,
        overwrite,
      });
      io.stdout(JSON.stringify(result, null, 2));
      return 0;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(message);
    return 1;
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
