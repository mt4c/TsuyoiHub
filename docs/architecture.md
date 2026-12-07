# TsuyoiHub Architecture

TsuyoiHub is a local-first, provider-agnostic hub for AI agents built on Node.js and TypeScript.

## 3-Layer Provider-Agnostic Integration

1. **MCP Server (`src/mcp`) — Primary Interface**
   - Streamable HTTP hosted by the local daemon, paired with a thin stdio shim for stdio-only MCP clients.
   - Server `instructions` direct clients to call `memory_bootstrap` at session start.
   - **Tools**:
     - Memory: `memory_bootstrap`
     - Knowledge Base: `kb_search`, `kb_upsert`
     - Agent Service Bus: `bus_register`, `bus_send`, `bus_poll`, `bus_wait`, `bus_task_create`, `bus_task_claim`, `bus_task_complete`
   - **Resources**: `tsuyoi://memory/common`, `tsuyoi://kb/<id>`

2. **CLI (`src/cli`, command `tsuyoi`) — Universal Fallback**
   - Shell-accessible interface for agents and users (`tsuyoi memory init`, `tsuyoi kb search`, `tsuyoi bus send`, `tsuyoi daemon`, `tsuyoi paths`, etc.).

3. **Bootstrap Pointer (`tsuyoi link-agent`)**
   - Generates or links a one-line pointer in agent instruction files (`AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, etc.) so agents load common rules from TsuyoiHub while keeping rules single-sourced.

## Core Domains

### 1. Common Init Memory (`src/domains/memory`)
- Curated, token-budgeted Markdown under `~/.tsuyoihub/memory/`:
  - `global.md` (always loaded)
  - `patterns/<job>.md` (job-specific patterns)
  - `repos/<repo>.md` (repository-specific guidance)
- `memory_bootstrap(repo?, role?)` returns merged active rules plus a compact index of available patterns and KB tags (progressive disclosure).

### 2. Knowledge Base (`src/domains/kb`)
- Persistent Markdown files with YAML frontmatter under `~/.tsuyoihub/kb/*.md`, indexed in SQLite FTS5 (BM25; extensible with local vector embeddings).
- Metadata fields: `id`, `title`, `tags`, `scope` (`global` | `repo:<name>` | `topic:<name>`), `summary`, `source_agent`, `created_at`, `updated_at`.

### 3. Agent Service Bus & Local Daemon (`src/domains/bus`, `src/daemon`)
- Single local daemon (`tsuyoi daemon` on `127.0.0.1:<port>`) authenticated with a local bearer token stored in `~/.tsuyoihub/local.yaml` (gitignored), backed by SQLite (`~/.tsuyoihub/state.db`) and SSE.
- **Agent Registry**: `bus_register` with role, repo, capabilities, and heartbeat tracking.
- **Direct & Topic Messaging**: `bus_send`, `bus_poll`, and `bus_wait` (long-poll timeout).
- **Shared Task / Handoff Queue**: `bus_task_create`, `bus_task_claim`, and `bus_task_complete` with KB entry references.

## Local-First, Git-Portable Storage (`~/.tsuyoihub/`)

All local state lives under `~/.tsuyoihub/` (overridable via `TSUYOIHUB_HOME`), cleanly split into **portable data** (safe to version in Git or copy between machines) and **machine-local state** (gitignored):

```text
~/.tsuyoihub/
├── .gitignore       # Excludes machine-local secrets, SQLite DB, and runtime files
├── config.yaml      # Portable, non-secret hub configuration (Git-tracked)
├── memory/          # Common init memory (Git-tracked)
│   ├── global.md    # Always-loaded common rules
│   ├── patterns/    # Job-specific patterns (<job>.md)
│   └── repos/       # Repo-specific memory (<repo>.md)
├── kb/              # Shared knowledge base (Markdown + YAML frontmatter, Git-tracked)
├── local.yaml       # Machine-local overrides & daemon bearer token (gitignored)
├── state.db         # SQLite database (rebuildable FTS5 index & bus state, gitignored)
└── run/             # Daemon runtime metadata (PID, port, locks, gitignored)
```

- **Markdown + YAML frontmatter** keeps memory and knowledge entries human-editable, diffable, and portable.
- **SQLite (FTS5)** provides fast full-text search across memory/KB documents and durable local state for the agent service bus, while remaining rebuildable on a new machine.
- **Portability (`src/storage/portable.ts`)**:
  - `tsuyoi init --git [--remote <url>]` turns `~/.tsuyoihub` directly into a Git repo with a safe `.gitignore`. On a second machine, clone the repo to `~/.tsuyoihub` and run `tsuyoi init` to recreate local-only directories without overwriting tracked data.
  - `tsuyoi export <dest> [--git] [--remote <url>] [--force]` exports only portable files (`config.yaml`, `memory/`, `kb/`, `.gitignore`), never copying `local.yaml`, `state.db*`, or `run/`.
  - `tsuyoi import <source> [--overwrite]` copies portable data into `~/.tsuyoihub` while preserving machine-local state.
