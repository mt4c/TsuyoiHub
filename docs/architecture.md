# TsuyoiHub Architecture

TsuyoiHub is a local-first, provider-agnostic hub for AI agents built on Node.js and TypeScript.

## Core Domains

1. **Common Init Memory (`src/domains/memory`)**
   - Shared rules, conventions, and workflows loaded by every agent during session initialization so agents follow consistent patterns for specific jobs.
   - Scoped by `global`, `project`, or `role` with priority ordering and tag filtering.

2. **Knowledge Base (`src/domains/kb`)**
   - Persistent repository where agents store knowledge gained during sessions and retrieve relevant entries on demand.
   - Backed by human-readable Markdown files with YAML frontmatter and indexed for full-text retrieval.

3. **Agent Service Bus (`src/domains/bus`)**
   - Local coordination layer enabling multiple agents (across providers and runtimes) to register capabilities, publish messages/events to topics, and consume/acknowledge work.

## Local-First Storage (`~/.tsuyoihub/`)

All local state lives under `~/.tsuyoihub/` (overridable via `TSUYOIHUB_HOME`):

```text
~/.tsuyoihub/
├── config.json      # Hub configuration
├── memory/          # Common init memory (Markdown + YAML frontmatter)
├── kb/              # Shared knowledge base (Markdown + YAML frontmatter)
├── tsuyoihub.db     # SQLite database (FTS5 search index & service bus state)
└── run/             # Daemon runtime metadata (PID, port, locks)
```

- **Markdown + YAML frontmatter** keeps memory and knowledge entries human-editable, diffable, and portable.
- **SQLite (FTS5)** provides fast full-text search across memory/KB documents and durable local state for the agent service bus.

## Runtime & Interfaces

- **Local Daemon (`src/daemon`)**: Single local process owning SQLite writes, file indexing, and the service bus broker.
- **MCP Server (`src/mcp`)**: Provider-agnostic Model Context Protocol interface supporting Streamable HTTP (hosted by the daemon) and a stdio shim for stdio-only MCP clients.
- **CLI (`src/cli`, command `tsuyoi`)**: User- and script-facing interface for managing the hub, inspecting paths/config, and interacting with memory, KB, and the bus.
