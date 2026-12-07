# TsuyoiHub

A local, provider-agnostic hub for AI agents featuring a shared knowledge base, common init memory, and an agent service bus for multi-agent cooperation.

## Core Capabilities

- **Knowledge Base (`src/domains/kb`)**: Store knowledge gained in agent sessions and retrieve it when needed.
- **Common Init Memory (`src/domains/memory`)**: Shared memory loaded by agents during initialization so they follow consistent patterns for specific jobs.
- **Agent Service Bus (`src/domains/bus`)**: Local coordination bus allowing different agents to discover each other and cooperate.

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
│   ├── config/               # Local storage path resolution (~/.tsuyoihub)
│   ├── storage/              # Markdown + frontmatter and SQLite FTS5 contracts
│   ├── domains/
│   │   ├── memory/           # Common init memory domain
│   │   ├── kb/               # Shared knowledge base domain
│   │   └── bus/              # Agent service bus domain
│   ├── daemon/               # Local daemon lifecycle and defaults
│   ├── mcp/                  # MCP server (Streamable HTTP + stdio shim)
│   ├── cli/                  # `tsuyoi` CLI entrypoint
│   └── index.ts              # Package exports
└── tests/                    # Vitest test suite
```

## Portability & Sync Across Machines

TsuyoiHub separates portable data (`config.yaml`, `memory/`, `kb/`) from machine-local state (`local.yaml`, `state.db*`, `run/`) so `~/.tsuyoihub/` can be managed directly as a Git repository or copied cleanly to another machine.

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

