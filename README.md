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
npm run dev:cli -- paths
```

