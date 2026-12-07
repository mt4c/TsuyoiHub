#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEffectiveConfig, resolveHubPaths, saveLocalConfig, savePortableConfig } from "../config/index.js";
import { TsuyoiDaemon } from "../daemon/index.js";
import type { BusTaskStatus } from "../domains/bus/index.js";
import { createStdioMcpServer } from "../mcp/index.js";
import { normalizeMetricsWindow, type LogLevel } from "../observability/index.js";
import { TsuyoiHubRuntime } from "../runtime.js";
import { exportHub, importHub, initHub } from "../storage/index.js";
import { linkAgentFile } from "./link-agent.js";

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
  readonly cwd?: string;
}

function formatHelp(): string {
  return [
    `${CLI_NAME} v${CLI_VERSION} — TsuyoiHub local AI agent hub`,
    "",
    "Usage:",
    `  ${CLI_NAME} <command> [options]`,
    "",
    "Hub & Portability:",
    "  init [--git] [--remote <url>]                     Initialize ~/.tsuyoihub (optionally as a Git repo)",
    "  export <dest> [--git] [--remote <url>] [--force]  Export portable data (config, memory, kb)",
    "  import <source> [--overwrite]                     Import portable data into ~/.tsuyoihub",
    "  link-agent [agents|claude|copilot|<path>]         Add TsuyoiHub bootstrap pointer to agent instructions",
    "  paths                                             Show resolved local storage paths (~/.tsuyoihub)",
    "",
    "Memory, KB & Service Bus:",
    "  memory init [--repo <name>] [--role <name>] [--json]   Load common init memory",
    "  kb search <query> [--tag <t>] [--scope <s>] [--limit <n>]",
    "  kb upsert --title <t> --content <c> [--id <id>] [--scope <s>] [--tag <t>] [--summary <s>] [--agent <a>]",
    "  secret status                                     Show Secret KB vault status",
    "  secret init --password <pw>                       Initialize encrypted Secret KB vault",
    "  secret search <query> --password <pw> [--scope <s>] [--tag <t>] [--limit <n>]",
    "  secret upsert --password <pw> --title <t> --content <c> [--id <id>] [--scope <s>] [--tag <t>]",
    "  secret delete <id> --password <pw>                Delete a Secret KB entry",
    "  logs [--level <debug|info|warn|error>] [--source <s>] [--search <q>] [--limit <n>]",
    "  metrics [--window <1h|24h|7d|30d>]                Show usage & latency metrics summary",
    "  bus register --agent <id> --name <n> [--role <r>] [--repo <r>] [--capability <c>]",
    "  bus agents                                        List registered agents",
    "  bus send --topic <t> --from <id> --payload <val> [--to <id>]",
    "  bus poll --agent <id> [--topic <t>] [--ack]",
    "  bus task create --title <t> --from <id> [--desc <d>] [--kb <id>]",
    "  bus task list [--status <open|claimed|completed>]",
    "  bus task claim <taskId> --agent <id>",
    "  bus task complete <taskId> --agent <id> [--summary <s>] [--kb <id>]",
    "",
    "Servers & Settings:",
    "  ui [--host <host>] [--port <port>] [--no-tray]    Start local server with Web UI and system tray icon",
    "  daemon [--host <host>] [--port <port>] [--no-tray] Start local HTTP + Web UI + MCP + SSE daemon",
    "  settings [set-port <port>] [--max-chars <n>]      View or update app settings (default port: 47891)",
    "  mcp                                               Start MCP stdio server",
    "",
    "Options:",
    "  -h, --help     Show help",
    "  -v, --version  Show version",
  ].join("\n");
}

function requireOptionValue(args: readonly string[], index: number, flag: string): { value: string; nextIndex: number } {
  const value = args[index + 1];
  if (value === undefined || value.startsWith("-")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return { value, nextIndex: index + 1 };
}

function parseMaybeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export async function runCli(argv: readonly string[], options: RunCliOptions = {}): Promise<number> {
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
          const parsed = requireOptionValue(rest, i, "--remote");
          remote = parsed.value;
          i = parsed.nextIndex;
        } else {
          throw new Error(`Unknown option for init: ${arg}`);
        }
      }
      const result = initHub({ paths, git, ...(remote !== undefined ? { remote } : {}) });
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
          const parsed = requireOptionValue(rest, i, "--remote");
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
      const result = importHub({ source, paths, overwrite });
      io.stdout(JSON.stringify(result, null, 2));
      return 0;
    }

    if (command === "link-agent") {
      const target = rest[0];
      const result = linkAgentFile({
        ...(target !== undefined ? { target } : {}),
        ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
      });
      io.stdout(JSON.stringify(result, null, 2));
      return 0;
    }

    if (command === "memory") {
      const [subcommand, ...subArgs] = rest;
      if (subcommand !== "init") {
        throw new Error(`Unknown memory subcommand: ${subcommand ?? "(missing)"}. Expected: init`);
      }
      let repo: string | undefined;
      let role: string | undefined;
      let asJson = false;
      for (let i = 0; i < subArgs.length; i++) {
        const arg = subArgs[i]!;
        if (arg === "--repo") {
          const parsed = requireOptionValue(subArgs, i, "--repo");
          repo = parsed.value;
          i = parsed.nextIndex;
        } else if (arg === "--role") {
          const parsed = requireOptionValue(subArgs, i, "--role");
          role = parsed.value;
          i = parsed.nextIndex;
        } else if (arg === "--json") {
          asJson = true;
        } else {
          throw new Error(`Unknown option for memory init: ${arg}`);
        }
      }
      const runtime = new TsuyoiHubRuntime({ paths });
      await runtime.open();
      try {
        const kbTags = await runtime.kb.listTags();
        const result = await runtime.memory.bootstrap(
          {
            ...(repo !== undefined ? { repo } : {}),
            ...(role !== undefined ? { role } : {}),
          },
          {
            ...(runtime.config.portable.memory?.maxBootstrapChars !== undefined
              ? { maxChars: runtime.config.portable.memory.maxBootstrapChars }
              : {}),
            kbTags,
          },
        );
        io.stdout(asJson ? JSON.stringify(result, null, 2) : result.mergedMarkdown);
      } finally {
        await runtime.close();
      }
      return 0;
    }

    if (command === "kb") {
      const [subcommand, ...subArgs] = rest;
      const runtime = new TsuyoiHubRuntime({ paths });
      await runtime.open();
      try {
        if (subcommand === "search") {
          const queryParts: string[] = [];
          const tags: string[] = [];
          let scope: string | undefined;
          let limit: number | undefined;

          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--tag") {
              const parsed = requireOptionValue(subArgs, i, "--tag");
              tags.push(parsed.value);
              i = parsed.nextIndex;
            } else if (arg === "--scope") {
              const parsed = requireOptionValue(subArgs, i, "--scope");
              scope = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--limit") {
              const parsed = requireOptionValue(subArgs, i, "--limit");
              limit = Number.parseInt(parsed.value, 10);
              i = parsed.nextIndex;
            } else if (arg.startsWith("-")) {
              throw new Error(`Unknown option for kb search: ${arg}`);
            } else {
              queryParts.push(arg);
            }
          }

          const results = await runtime.kb.search({
            text: queryParts.join(" "),
            ...(tags.length > 0 ? { tags } : {}),
            ...(scope !== undefined ? { scope } : {}),
            ...(limit !== undefined && Number.isFinite(limit) && limit > 0 ? { limit } : {}),
          });
          io.stdout(JSON.stringify({ results }, null, 2));
          return 0;
        }

        if (subcommand === "upsert") {
          let id: string | undefined;
          let title: string | undefined;
          let content: string | undefined;
          let summary: string | undefined;
          let scope: string | undefined;
          let sourceAgent: string | undefined;
          const tags: string[] = [];

          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--id") {
              const parsed = requireOptionValue(subArgs, i, "--id");
              id = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--title") {
              const parsed = requireOptionValue(subArgs, i, "--title");
              title = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--content") {
              const parsed = requireOptionValue(subArgs, i, "--content");
              content = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--summary") {
              const parsed = requireOptionValue(subArgs, i, "--summary");
              summary = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--scope") {
              const parsed = requireOptionValue(subArgs, i, "--scope");
              scope = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--agent") {
              const parsed = requireOptionValue(subArgs, i, "--agent");
              sourceAgent = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--tag") {
              const parsed = requireOptionValue(subArgs, i, "--tag");
              tags.push(parsed.value);
              i = parsed.nextIndex;
            } else {
              throw new Error(`Unknown option for kb upsert: ${arg}`);
            }
          }

          if (!title || content === undefined) {
            throw new Error("kb upsert requires --title and --content");
          }

          const entry = await runtime.kb.upsert({
            ...(id !== undefined ? { id } : {}),
            title,
            content,
            ...(summary !== undefined ? { summary } : {}),
            ...(scope !== undefined ? { scope } : {}),
            ...(tags.length > 0 ? { tags } : {}),
            ...(sourceAgent !== undefined ? { sourceAgent } : {}),
          });
          io.stdout(JSON.stringify(entry, null, 2));
          return 0;
        }

        throw new Error(`Unknown kb subcommand: ${subcommand ?? "(missing)"}. Expected: search, upsert`);
      } finally {
        await runtime.close();
      }
    }

    if (command === "bus") {
      const [subcommand, ...subArgs] = rest;
      const runtime = new TsuyoiHubRuntime({ paths });
      await runtime.open();
      try {
        if (subcommand === "agents") {
          const agents = await runtime.bus.listAgents();
          io.stdout(JSON.stringify({ agents }, null, 2));
          return 0;
        }

        if (subcommand === "register") {
          let agentId: string | undefined;
          let name: string | undefined;
          let role: string | undefined;
          let repo: string | undefined;
          const capabilities: string[] = [];
          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--agent") {
              const parsed = requireOptionValue(subArgs, i, "--agent");
              agentId = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--name") {
              const parsed = requireOptionValue(subArgs, i, "--name");
              name = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--role") {
              const parsed = requireOptionValue(subArgs, i, "--role");
              role = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--repo") {
              const parsed = requireOptionValue(subArgs, i, "--repo");
              repo = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--capability") {
              const parsed = requireOptionValue(subArgs, i, "--capability");
              capabilities.push(parsed.value);
              i = parsed.nextIndex;
            } else {
              throw new Error(`Unknown option for bus register: ${arg}`);
            }
          }
          if (!agentId || !name) {
            throw new Error("bus register requires --agent and --name");
          }
          const reg = await runtime.bus.registerAgent({
            agentId,
            name,
            ...(role !== undefined ? { role } : {}),
            ...(repo !== undefined ? { repo } : {}),
            ...(capabilities.length > 0 ? { capabilities } : {}),
          });
          io.stdout(JSON.stringify(reg, null, 2));
          return 0;
        }

        if (subcommand === "send") {
          let topic: string | undefined;
          let senderId: string | undefined;
          let recipientId: string | undefined;
          let rawPayload: string | undefined;
          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--topic") {
              const parsed = requireOptionValue(subArgs, i, "--topic");
              topic = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--from") {
              const parsed = requireOptionValue(subArgs, i, "--from");
              senderId = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--to") {
              const parsed = requireOptionValue(subArgs, i, "--to");
              recipientId = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--payload") {
              const parsed = requireOptionValue(subArgs, i, "--payload");
              rawPayload = parsed.value;
              i = parsed.nextIndex;
            } else {
              throw new Error(`Unknown option for bus send: ${arg}`);
            }
          }
          if (!topic || !senderId || rawPayload === undefined) {
            throw new Error("bus send requires --topic, --from, and --payload");
          }
          const msg = await runtime.bus.publish({
            topic,
            senderId,
            payload: parseMaybeJson(rawPayload),
            ...(recipientId !== undefined ? { recipientId } : {}),
          });
          io.stdout(JSON.stringify(msg, null, 2));
          return 0;
        }

        if (subcommand === "poll") {
          let agentId: string | undefined;
          let topic: string | undefined;
          let autoAck = false;
          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--agent") {
              const parsed = requireOptionValue(subArgs, i, "--agent");
              agentId = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--topic") {
              const parsed = requireOptionValue(subArgs, i, "--topic");
              topic = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--ack") {
              autoAck = true;
            } else {
              throw new Error(`Unknown option for bus poll: ${arg}`);
            }
          }
          if (!agentId) {
            throw new Error("bus poll requires --agent");
          }
          const messages = await runtime.bus.consume({
            agentId,
            ...(topic !== undefined ? { topic } : {}),
            autoAck,
          });
          io.stdout(JSON.stringify({ messages }, null, 2));
          return 0;
        }

        if (subcommand === "task") {
          const [action, ...taskArgs] = subArgs;
          if (action === "list") {
            let status: BusTaskStatus | undefined;
            for (let i = 0; i < taskArgs.length; i++) {
              const arg = taskArgs[i]!;
              if (arg === "--status") {
                const parsed = requireOptionValue(taskArgs, i, "--status");
                if (parsed.value !== "open" && parsed.value !== "claimed" && parsed.value !== "completed") {
                  throw new Error(`Invalid status: ${parsed.value}`);
                }
                status = parsed.value;
                i = parsed.nextIndex;
              } else {
                throw new Error(`Unknown option for bus task list: ${arg}`);
              }
            }
            const tasks = await runtime.bus.listTasks(status);
            io.stdout(JSON.stringify({ tasks }, null, 2));
            return 0;
          }

          if (action === "create") {
            let title: string | undefined;
            let description = "";
            let createdBy: string | undefined;
            const kbRefs: string[] = [];
            for (let i = 0; i < taskArgs.length; i++) {
              const arg = taskArgs[i]!;
              if (arg === "--title") {
                const parsed = requireOptionValue(taskArgs, i, "--title");
                title = parsed.value;
                i = parsed.nextIndex;
              } else if (arg === "--desc") {
                const parsed = requireOptionValue(taskArgs, i, "--desc");
                description = parsed.value;
                i = parsed.nextIndex;
              } else if (arg === "--from") {
                const parsed = requireOptionValue(taskArgs, i, "--from");
                createdBy = parsed.value;
                i = parsed.nextIndex;
              } else if (arg === "--kb") {
                const parsed = requireOptionValue(taskArgs, i, "--kb");
                kbRefs.push(parsed.value);
                i = parsed.nextIndex;
              } else {
                throw new Error(`Unknown option for bus task create: ${arg}`);
              }
            }
            if (!title || !createdBy) {
              throw new Error("bus task create requires --title and --from");
            }
            const task = await runtime.bus.createTask({
              title,
              description,
              createdBy,
              ...(kbRefs.length > 0 ? { kbRefs } : {}),
            });
            io.stdout(JSON.stringify(task, null, 2));
            return 0;
          }

          if (action === "claim") {
            const taskId = taskArgs[0];
            let agentId: string | undefined;
            for (let i = 1; i < taskArgs.length; i++) {
              const arg = taskArgs[i]!;
              if (arg === "--agent") {
                const parsed = requireOptionValue(taskArgs, i, "--agent");
                agentId = parsed.value;
                i = parsed.nextIndex;
              } else {
                throw new Error(`Unknown option for bus task claim: ${arg}`);
              }
            }
            if (!taskId || !agentId) {
              throw new Error("bus task claim requires <taskId> and --agent");
            }
            const task = await runtime.bus.claimTask(taskId, agentId);
            io.stdout(JSON.stringify({ claimed: task !== undefined, task: task ?? null }, null, 2));
            return task ? 0 : 1;
          }

          if (action === "complete") {
            const taskId = taskArgs[0];
            let agentId: string | undefined;
            let resultSummary: string | undefined;
            const kbRefs: string[] = [];
            for (let i = 1; i < taskArgs.length; i++) {
              const arg = taskArgs[i]!;
              if (arg === "--agent") {
                const parsed = requireOptionValue(taskArgs, i, "--agent");
                agentId = parsed.value;
                i = parsed.nextIndex;
              } else if (arg === "--summary") {
                const parsed = requireOptionValue(taskArgs, i, "--summary");
                resultSummary = parsed.value;
                i = parsed.nextIndex;
              } else if (arg === "--kb") {
                const parsed = requireOptionValue(taskArgs, i, "--kb");
                kbRefs.push(parsed.value);
                i = parsed.nextIndex;
              } else {
                throw new Error(`Unknown option for bus task complete: ${arg}`);
              }
            }
            if (!taskId || !agentId) {
              throw new Error("bus task complete requires <taskId> and --agent");
            }
            const task = await runtime.bus.completeTask({
              taskId,
              agentId,
              ...(resultSummary !== undefined ? { resultSummary } : {}),
              ...(kbRefs.length > 0 ? { kbRefs } : {}),
            });
            io.stdout(JSON.stringify({ completed: task !== undefined, task: task ?? null }, null, 2));
            return task ? 0 : 1;
          }

          throw new Error(`Unknown bus task action: ${action ?? "(missing)"}. Expected: create, list, claim, complete`);
        }

        throw new Error(`Unknown bus subcommand: ${subcommand ?? "(missing)"}. Expected: register, agents, send, poll, task`);
      } finally {
        await runtime.close();
      }
    }

    if (command === "secret") {
      const [subcommand, ...subArgs] = rest;
      const runtime = new TsuyoiHubRuntime({ paths });
      await runtime.open();
      try {
        const resolvePassword = (explicit: string | undefined): string => {
          const envPw = (options.env ?? process.env)["TSUYOIHUB_SECRET_PASSWORD"];
          const pw = explicit ?? envPw;
          if (!pw) {
            throw new Error("Password required: pass --password <pw> or set TSUYOIHUB_SECRET_PASSWORD");
          }
          return pw;
        };

        if (!subcommand || subcommand === "status") {
          io.stdout(JSON.stringify(runtime.secretKb.getStatus(), null, 2));
          return 0;
        }

        if (subcommand === "init") {
          let password: string | undefined;
          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--password") {
              const parsed = requireOptionValue(subArgs, i, "--password");
              password = parsed.value;
              i = parsed.nextIndex;
            } else {
              throw new Error(`Unknown option for secret init: ${arg}`);
            }
          }
          const status = await runtime.secretKb.initialize(resolvePassword(password));
          io.stdout(JSON.stringify(status, null, 2));
          return 0;
        }

        if (subcommand === "search") {
          let password: string | undefined;
          let scope: string | undefined;
          let limit: number | undefined;
          const tags: string[] = [];
          const queryParts: string[] = [];
          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--password") {
              const parsed = requireOptionValue(subArgs, i, "--password");
              password = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--scope") {
              const parsed = requireOptionValue(subArgs, i, "--scope");
              scope = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--tag") {
              const parsed = requireOptionValue(subArgs, i, "--tag");
              tags.push(parsed.value);
              i = parsed.nextIndex;
            } else if (arg === "--limit") {
              const parsed = requireOptionValue(subArgs, i, "--limit");
              limit = Number.parseInt(parsed.value, 10);
              i = parsed.nextIndex;
            } else if (arg.startsWith("-")) {
              throw new Error(`Unknown option for secret search: ${arg}`);
            } else {
              queryParts.push(arg);
            }
          }
          await runtime.secretKb.unlock(resolvePassword(password));
          const results = await runtime.secretKb.search({
            text: queryParts.join(" "),
            ...(scope !== undefined ? { scope } : {}),
            ...(tags.length > 0 ? { tags } : {}),
            ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
          });
          io.stdout(JSON.stringify({ results }, null, 2));
          return 0;
        }

        if (subcommand === "upsert") {
          let password: string | undefined;
          let id: string | undefined;
          let title: string | undefined;
          let content: string | undefined;
          let summary: string | undefined;
          let scope: string | undefined;
          const tags: string[] = [];
          for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--password") {
              const parsed = requireOptionValue(subArgs, i, "--password");
              password = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--id") {
              const parsed = requireOptionValue(subArgs, i, "--id");
              id = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--title") {
              const parsed = requireOptionValue(subArgs, i, "--title");
              title = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--content") {
              const parsed = requireOptionValue(subArgs, i, "--content");
              content = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--summary") {
              const parsed = requireOptionValue(subArgs, i, "--summary");
              summary = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--scope") {
              const parsed = requireOptionValue(subArgs, i, "--scope");
              scope = parsed.value;
              i = parsed.nextIndex;
            } else if (arg === "--tag") {
              const parsed = requireOptionValue(subArgs, i, "--tag");
              tags.push(parsed.value);
              i = parsed.nextIndex;
            } else {
              throw new Error(`Unknown option for secret upsert: ${arg}`);
            }
          }
          if (!title || content === undefined) {
            throw new Error("secret upsert requires --title and --content");
          }
          await runtime.secretKb.unlock(resolvePassword(password));
          const entry = await runtime.secretKb.upsert({
            ...(id !== undefined ? { id } : {}),
            title,
            content,
            ...(summary !== undefined ? { summary } : {}),
            ...(scope !== undefined ? { scope } : {}),
            ...(tags.length > 0 ? { tags } : {}),
          });
          io.stdout(JSON.stringify(entry, null, 2));
          return 0;
        }

        if (subcommand === "delete") {
          const id = subArgs[0];
          let password: string | undefined;
          for (let i = 1; i < subArgs.length; i++) {
            const arg = subArgs[i]!;
            if (arg === "--password") {
              const parsed = requireOptionValue(subArgs, i, "--password");
              password = parsed.value;
              i = parsed.nextIndex;
            } else {
              throw new Error(`Unknown option for secret delete: ${arg}`);
            }
          }
          if (!id) {
            throw new Error("secret delete requires <id>");
          }
          await runtime.secretKb.unlock(resolvePassword(password));
          const deleted = await runtime.secretKb.remove(id);
          io.stdout(JSON.stringify({ deleted, id }, null, 2));
          return deleted ? 0 : 1;
        }

        throw new Error(`Unknown secret subcommand: ${subcommand}. Expected: status, init, search, upsert, delete`);
      } finally {
        await runtime.close();
      }
    }

    if (command === "logs") {
      let level: LogLevel | undefined;
      let source: string | undefined;
      let search: string | undefined;
      let limit = 100;
      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!;
        if (arg === "--level") {
          const parsed = requireOptionValue(rest, i, "--level");
          if (parsed.value !== "debug" && parsed.value !== "info" && parsed.value !== "warn" && parsed.value !== "error") {
            throw new Error(`Invalid log level: ${parsed.value}`);
          }
          level = parsed.value;
          i = parsed.nextIndex;
        } else if (arg === "--source") {
          const parsed = requireOptionValue(rest, i, "--source");
          source = parsed.value;
          i = parsed.nextIndex;
        } else if (arg === "--search") {
          const parsed = requireOptionValue(rest, i, "--search");
          search = parsed.value;
          i = parsed.nextIndex;
        } else if (arg === "--limit") {
          const parsed = requireOptionValue(rest, i, "--limit");
          limit = Number.parseInt(parsed.value, 10);
          i = parsed.nextIndex;
        } else {
          throw new Error(`Unknown option for logs: ${arg}`);
        }
      }
      const runtime = new TsuyoiHubRuntime({ paths });
      await runtime.open();
      try {
        const logs = runtime.observability.logger.queryLogs({
          ...(level !== undefined ? { level } : {}),
          ...(source !== undefined ? { source } : {}),
          ...(search !== undefined ? { search } : {}),
          limit,
        });
        io.stdout(
          JSON.stringify(
            { logs, retention: runtime.observability.logger.getRetentionStats() },
            null,
            2,
          ),
        );
        return 0;
      } finally {
        await runtime.close();
      }
    }

    if (command === "metrics") {
      let windowRaw: string | undefined;
      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!;
        if (arg === "--window") {
          const parsed = requireOptionValue(rest, i, "--window");
          windowRaw = parsed.value;
          i = parsed.nextIndex;
        } else {
          throw new Error(`Unknown option for metrics: ${arg}`);
        }
      }
      const runtime = new TsuyoiHubRuntime({ paths });
      await runtime.open();
      try {
        const summary = runtime.observability.metrics.getSummary(normalizeMetricsWindow(windowRaw));
        io.stdout(JSON.stringify(summary, null, 2));
        return 0;
      } finally {
        await runtime.close();
      }
    }

    if (command === "settings") {
      const [subcommand, ...subArgs] = rest;
      if (!subcommand || subcommand === "show") {
        initHub({ paths });
        const config = loadEffectiveConfig(paths);
        io.stdout(
          JSON.stringify(
            {
              daemon: {
                host: config.local.daemon.host,
                port: config.local.daemon.port,
              },
              memory: config.portable.memory,
              paths: {
                configPath: paths.configPath,
                localConfigPath: paths.localConfigPath,
              },
            },
            null,
            2,
          ),
        );
        return 0;
      }

      if (subcommand === "set-port") {
        const rawPort = subArgs[0];
        if (!rawPort) {
          throw new Error("settings set-port requires a port number (1024-65535)");
        }
        const parsedPort = Number.parseInt(rawPort, 10);
        initHub({ paths });
        const updated = saveLocalConfig(paths, { port: parsedPort });
        io.stdout(`Updated TsuyoiHub server port to ${updated.daemon.port} in ${paths.localConfigPath}`);
        return 0;
      }

      if (subcommand === "--max-chars") {
        const rawMax = subArgs[0];
        if (!rawMax) {
          throw new Error("settings --max-chars requires an integer");
        }
        initHub({ paths });
        const updated = savePortableConfig(paths, { maxBootstrapChars: Number.parseInt(rawMax, 10) });
        io.stdout(`Updated memory.maxBootstrapChars to ${updated.memory?.maxBootstrapChars} in ${paths.configPath}`);
        return 0;
      }

      throw new Error(`Unknown settings subcommand: ${subcommand}. Expected: show, set-port <port>`);
    }

    if (command === "daemon" || command === "ui") {
      let host: string | undefined;
      let port: number | undefined;
      let tray = true;
      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!;
        if (arg === "--host") {
          const parsed = requireOptionValue(rest, i, "--host");
          host = parsed.value;
          i = parsed.nextIndex;
        } else if (arg === "--port") {
          const parsed = requireOptionValue(rest, i, "--port");
          port = Number.parseInt(parsed.value, 10);
          i = parsed.nextIndex;
        } else if (arg === "--no-tray") {
          tray = false;
        } else {
          throw new Error(`Unknown option for ${command}: ${arg}`);
        }
      }

      let triggerShutdown: (() => void) | undefined;
      const daemon = new TsuyoiDaemon({
        paths,
        ...(host !== undefined ? { host } : {}),
        ...(port !== undefined && Number.isFinite(port) ? { port } : {}),
        tray,
        onQuitRequested: () => {
          triggerShutdown?.();
        },
      });
      const status = await daemon.start();
      io.stdout(
        `TsuyoiHub listening on http://${status.host}:${status.port}/ (UI: /, MCP: /mcp, SSE: /events, tray: ${tray ? "on" : "off"}, token in ${paths.localConfigPath})`,
      );
      await new Promise<void>((resolve) => {
        let done = false;
        const shutdown = (): void => {
          if (done) {
            return;
          }
          done = true;
          void daemon.stop().finally(resolve);
        };
        triggerShutdown = shutdown;
        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
      });
      return 0;
    }

    if (command === "mcp") {
      const server = createStdioMcpServer(paths);
      await server.start();
      await new Promise<void>((resolve) => {
        const shutdown = (): void => {
          void server.stop().finally(resolve);
        };
        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
      });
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
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
