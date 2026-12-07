# TsuyoiHub

A local, provider-agnostic hub for AI agents featuring a shared knowledge base, common init memory, and an agent service bus for multi-agent cooperation.

## Core Capabilities

- **Knowledge Base (`src/domains/kb`)**: Store knowledge gained in agent sessions and retrieve it when needed.
- **Secret Knowledge Base (`src/domains/secret-kb`)**: Password-protected, AES-256-GCM encrypted vault (`~/.tsuyoihub/secret-kb/`) with in-memory `:memory:` SQLite FTS5 search while unlocked, idle auto-lock, and Git-portable ciphertext.
- **Common Init Memory (`src/domains/memory`)**: Shared memory loaded by agents during initialization so they follow consistent patterns for specific jobs.
- **Agent Service Bus (`src/domains/bus`)**: Local coordination bus allowing different agents to discover each other and cooperate.
- **Dashboard Metrics & Auto-Rotating Logs (`src/observability`)**: Usage and latency metrics (`p50`/`p95`/`p99`, charts, top operations) plus structured logs with daily/size rotation and automatic 30-day deletion.

## Architecture

TsuyoiHub is built with TypeScript on Node.js (`>= 22`) using a local-first storage layout under `~/.tsuyoihub/` (overridable via `TSUYOIHUB_HOME`):

- **Markdown + YAML frontmatter** for common init memory and knowledge base documents.
- **SQLite FTS5** for full-text search indexing and service bus state.
- **Local Daemon (`src/daemon`)**, **MCP Server (`src/mcp`, Streamable HTTP + stdio shim)**, and **`tsuyoi` CLI (`src/cli`)**.

See [docs/architecture.md](docs/architecture.md) for details.

## Repository Layout

```text
├── docs/
│   └── architecture.md       # System architecture and storage design
├── src/
│   ├── config/               # Path resolution and portable/local YAML config
│   ├── storage/              # Frontmatter, SQLite FTS5 store, and Git-portable export/import
│   ├── domains/
│   │   ├── memory/           # Common init memory store & progressive-disclosure bootstrap
│   │   ├── kb/               # Shared knowledge base (Markdown + SQLite FTS5 BM25)
│   │   └── bus/              # Agent service bus (registry, messaging, long-poll, task queue)
│   ├── runtime.ts            # TsuyoiHubRuntime facade wiring config, storage, and domains
│   ├── daemon/               # Local HTTP daemon (/mcp, /events SSE, /api/*, bearer auth)
│   ├── mcp/                  # MCP server (10 tools, 2 resources, Streamable HTTP + stdio)
│   ├── cli/                  # `tsuyoi` CLI and `link-agent` bootstrap pointer generator
│   └── index.ts              # Package exports
└── tests/                    # Vitest test suite
```

## Usage

### Start the Local Management UI, Daemon, or MCP Server

```bash
# Start the local server with the Management Web UI, system tray icon, MCP, and SSE
# Defaults to 127.0.0.1:47891 (high non-regular port to avoid blocking local dev servers)
# Left-click the tray icon to open the Web UI; right-click for Open Web UI, App Settings, and Stop TsuyoiHub
tsuyoi ui
# (or `tsuyoi daemon`; pass `--no-tray` to run headless without a tray icon)

# Change the configured port from the CLI or in the Web UI under App Settings
tsuyoi settings
tsuyoi settings set-port 48123

# Or run the MCP server directly over stdio for stdio-only MCP clients
tsuyoi mcp
```

MCP clients receive 10 tools (`memory_bootstrap`, `kb_search`, `kb_upsert`, `bus_register`, `bus_send`, `bus_poll`, `bus_wait`, `bus_task_create`, `bus_task_claim`, `bus_task_complete`) and 2 resources (`tsuyoi://memory/common`, `tsuyoi://kb/{id}`).

### Link Agent Instruction Files

Add a single-sourced bootstrap pointer to `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, or a custom file:

```bash
tsuyoi link-agent agents
tsuyoi link-agent claude
tsuyoi link-agent copilot
```

### CLI Commands

```bash
# Common Init Memory
tsuyoi memory init --repo my-repo --role code-review

# Knowledge Base
tsuyoi kb upsert --title "Windows Paths" --content "Always use node:path." --tag windows --scope global
tsuyoi kb search "windows path" --tag windows

# Secret Knowledge Base (AES-256-GCM encrypted at rest)
tsuyoi secret status
tsuyoi secret init --password "<passphrase>"
tsuyoi secret upsert --title "Prod API Token" --content "..." --password "<passphrase>"
tsuyoi secret search "prod" --password "<passphrase>"

# Metrics & Logs (auto-rotated, 30-day automatic deletion)
tsuyoi metrics --window 24h
tsuyoi logs --level info --limit 50

# Agent Service Bus
tsuyoi bus register --agent worker-1 --name "Worker 1" --role coder --repo my-repo
tsuyoi bus send --topic handoff --from worker-1 --to reviewer-1 --payload '{"pr":42}'
tsuyoi bus poll --agent reviewer-1 --ack
tsuyoi bus task create --title "Review PR #42" --from worker-1
tsuyoi bus task claim <taskId> --agent reviewer-1
tsuyoi bus task complete <taskId> --agent reviewer-1 --summary "Looks good"
```

## Portability & Sync Across Machines

TsuyoiHub separates portable data (`config.yaml`, `memory/`, `kb/`, `secret-kb/`) from machine-local state (`local.yaml`, `state.db*`, `run/`, `logs/`, `metrics/`) so `~/.tsuyoihub/` can be managed directly as a Git repository or copied cleanly to another machine.

### Option 1: Keep `~/.tsuyoihub` as a Git repo

```bash
# On Machine A
tsuyoi init --git --remote <your-private-repo-url>
git -C ~/.tsuyoihub push -u origin main

# On Machine B
git clone <your-private-repo-url> ~/.tsuyoihub
tsuyoi init
```

### Option 2: Export and import a portable folder

```bash
# Export portable data only (excludes local.yaml, state.db, run/)
tsuyoi export ./tsuyoihub-backup
# Or export as a ready-to-push Git repository
tsuyoi export ./tsuyoihub-repo --git --remote <your-private-repo-url>

# Import on another machine (preserves local.yaml and state.db)
tsuyoi import ./tsuyoihub-backup
# Pass --overwrite to replace existing files
tsuyoi import ./tsuyoihub-backup --overwrite
```

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

Run the CLI locally during development:

```bash
npm run dev:cli -- --help
npm run dev:cli -- init --git
npm run dev:cli -- paths
```

