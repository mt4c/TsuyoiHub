import { performance } from "node:perf_hooks";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { SecretKbLockedError } from "../domains/secret-kb/index.js";
import type { TsuyoiHubRuntime } from "../runtime.js";

export const MCP_SERVER_NAME = "tsuyoihub";
export const MCP_SERVER_VERSION = "0.1.0";
export const MCP_SERVER_INSTRUCTIONS =
  "TsuyoiHub is a local shared hub for AI agents. Call `memory_bootstrap` at session start (passing your repo and role if known) to load common rules and discover available patterns and KB tags. Use `kb_search` / `kb_upsert` to retrieve and save reusable knowledge, `secret_kb_*` for password-protected sensitive knowledge when unlocked by the user, and `bus_*` tools to coordinate with other local agents.";

function jsonContent(data: unknown, isError?: boolean) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function trackMcpTool<T>(
  runtime: TsuyoiHubRuntime,
  toolName: string,
  fn: () => Promise<T>,
): Promise<T> {
  const start = performance.now();
  try {
    const result = await fn();
    const durationMs = performance.now() - start;
    runtime.observability.metrics.record({
      kind: "mcp",
      name: toolName,
      ok: true,
      durationMs,
    });
    runtime.observability.logger.info("mcp", `Tool ${toolName} succeeded`, {
      tool: toolName,
      durationMs,
    });
    return result;
  } catch (err) {
    const durationMs = performance.now() - start;
    runtime.observability.metrics.record({
      kind: "mcp",
      name: toolName,
      ok: false,
      durationMs,
    });
    runtime.observability.logger.error(
      "mcp",
      `Tool ${toolName} failed: ${err instanceof Error ? err.message : String(err)}`,
      { tool: toolName, durationMs },
    );
    throw err;
  }
}

/**
 * Creates an MCP server wired to the TsuyoiHub runtime with all memory, KB, and bus tools & resources.
 */
export function createTsuyoiMcpServer(runtime: TsuyoiHubRuntime): McpServer {
  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
    },
    {
      instructions: MCP_SERVER_INSTRUCTIONS,
    },
  );

  server.registerTool(
    "memory_bootstrap",
    {
      description:
        "Load active common init memory rules (global, repo, and role/pattern) plus a compact index of available patterns and KB tags.",
      inputSchema: {
        repo: z.string().optional().describe("Current repository or project name"),
        role: z.string().optional().describe("Agent role or job pattern name"),
        tags: z.array(z.string()).optional().describe("Optional tags to include"),
        maxChars: z.number().int().positive().optional().describe("Optional character budget override"),
      },
    },
    async ({ repo, role, tags, maxChars }) => {
      const kbTags = await runtime.kb.listTags();
      const budget = maxChars ?? runtime.config.portable.memory?.maxBootstrapChars;
      const result = await runtime.memory.bootstrap(
        {
          ...(repo !== undefined ? { repo } : {}),
          ...(role !== undefined ? { role } : {}),
          ...(tags !== undefined ? { tags } : {}),
        },
        {
          ...(budget !== undefined ? { maxChars: budget } : {}),
          kbTags,
        },
      );
      return jsonContent(result);
    },
  );

  server.registerTool(
    "kb_search",
    {
      description: "Search the shared local knowledge base using SQLite FTS5 BM25 ranking.",
      inputSchema: {
        text: z.string().describe("Search query text (empty string lists recent entries)"),
        tags: z.array(z.string()).optional().describe("Filter entries containing all specified tags"),
        scope: z.string().optional().describe("Optional scope filter (global, repo:<name>, topic:<name>)"),
        limit: z.number().int().positive().max(100).optional().describe("Maximum results to return"),
      },
    },
    async ({ text, tags, scope, limit }) =>
      trackMcpTool(runtime, "kb_search", async () => {
        const results = await runtime.kb.search({
          text,
          ...(tags !== undefined ? { tags } : {}),
          ...(scope !== undefined ? { scope } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });
        if (text.trim().length > 0) {
          for (const item of results.slice(0, 5)) {
            runtime.observability.metrics.record({
              kind: "kb",
              name: "kb.hit",
              ok: true,
              durationMs: 0,
              resourceId: item.entry.id,
              resourceTitle: item.entry.title,
            });
          }
        }
        return jsonContent({ results });
      }),
  );

  server.registerTool(
    "secret_kb_status",
    {
      description: "Check whether the password-protected Secret KB is initialized and unlocked.",
      inputSchema: {},
    },
    async () =>
      trackMcpTool(runtime, "secret_kb_status", async () => {
        return jsonContent(runtime.secretKb.getStatus());
      }),
  );

  server.registerTool(
    "secret_kb_search",
    {
      description:
        "Search the password-protected Secret KB (only available when unlocked by the user in the Web UI or CLI).",
      inputSchema: {
        text: z.string().describe("Search query text (empty string lists recent secret entries)"),
        tags: z.array(z.string()).optional().describe("Filter entries containing all specified tags"),
        scope: z.string().optional().describe("Optional scope filter"),
        limit: z.number().int().positive().max(100).optional().describe("Maximum results to return"),
      },
    },
    async ({ text, tags, scope, limit }) =>
      trackMcpTool(runtime, "secret_kb_search", async () => {
        try {
          const results = await runtime.secretKb.search({
            text,
            ...(tags !== undefined ? { tags } : {}),
            ...(scope !== undefined ? { scope } : {}),
            ...(limit !== undefined ? { limit } : {}),
          });
          return jsonContent({ results });
        } catch (err) {
          if (err instanceof SecretKbLockedError) {
            return jsonContent({ locked: true, error: err.message }, true);
          }
          throw err;
        }
      }),
  );

  server.registerTool(
    "secret_kb_upsert",
    {
      description:
        "Create or update an encrypted entry in the Secret KB (only available while unlocked).",
      inputSchema: {
        id: z.string().optional().describe("Optional stable ID (slugified from title if omitted)"),
        title: z.string().min(1).describe("Entry title"),
        content: z.string().describe("Sensitive Markdown body content (encrypted at rest)"),
        summary: z.string().optional().describe("Short one-line summary"),
        scope: z.string().optional().describe("Scope such as global, repo:<name>, or topic:<name>"),
        tags: z.array(z.string()).optional().describe("Searchable tags"),
        sourceAgent: z.string().optional().describe("Identifier of the agent creating this entry"),
      },
    },
    async ({ id, title, content, summary, scope, tags, sourceAgent }) =>
      trackMcpTool(runtime, "secret_kb_upsert", async () => {
        try {
          const entry = await runtime.secretKb.upsert({
            ...(id !== undefined ? { id } : {}),
            title,
            content,
            ...(summary !== undefined ? { summary } : {}),
            ...(scope !== undefined ? { scope } : {}),
            ...(tags !== undefined ? { tags } : {}),
            ...(sourceAgent !== undefined ? { sourceAgent } : {}),
          });
          return jsonContent(entry);
        } catch (err) {
          if (err instanceof SecretKbLockedError) {
            return jsonContent({ locked: true, error: err.message }, true);
          }
          throw err;
        }
      }),
  );

  server.registerTool(
    "secret_kb_delete",
    {
      description: "Delete an encrypted entry from the Secret KB (only available while unlocked).",
      inputSchema: {
        id: z.string().min(1).describe("Entry ID to delete"),
      },
    },
    async ({ id }) =>
      trackMcpTool(runtime, "secret_kb_delete", async () => {
        try {
          const deleted = await runtime.secretKb.remove(id);
          return jsonContent({ deleted, id });
        } catch (err) {
          if (err instanceof SecretKbLockedError) {
            return jsonContent({ locked: true, error: err.message }, true);
          }
          throw err;
        }
      }),
  );

  server.registerTool(
    "kb_upsert",
    {
      description: "Create or update a Markdown knowledge base entry and refresh the FTS5 index.",
      inputSchema: {
        id: z.string().optional().describe("Optional stable ID (slugified from title if omitted)"),
        title: z.string().min(1).describe("Entry title"),
        content: z.string().describe("Markdown body content"),
        summary: z.string().optional().describe("Short one-line summary"),
        scope: z.string().optional().describe("Scope such as global, repo:<name>, or topic:<name>"),
        tags: z.array(z.string()).optional().describe("Searchable tags"),
        sourceAgent: z.string().optional().describe("Identifier of the agent creating this entry"),
      },
    },
    async ({ id, title, content, summary, scope, tags, sourceAgent }) => {
      const entry = await runtime.kb.upsert({
        ...(id !== undefined ? { id } : {}),
        title,
        content,
        ...(summary !== undefined ? { summary } : {}),
        ...(scope !== undefined ? { scope } : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(sourceAgent !== undefined ? { sourceAgent } : {}),
      });
      return jsonContent(entry);
    },
  );

  server.registerTool(
    "bus_register",
    {
      description: "Register or refresh an agent's presence and capabilities on the local service bus.",
      inputSchema: {
        agentId: z.string().min(1),
        name: z.string().min(1),
        role: z.string().optional(),
        repo: z.string().optional(),
        provider: z.string().optional(),
        capabilities: z.array(z.string()).optional(),
      },
    },
    async ({ agentId, name, role, repo, provider, capabilities }) => {
      const registration = await runtime.bus.registerAgent({
        agentId,
        name,
        ...(role !== undefined ? { role } : {}),
        ...(repo !== undefined ? { repo } : {}),
        ...(provider !== undefined ? { provider } : {}),
        ...(capabilities !== undefined ? { capabilities } : {}),
      });
      return jsonContent(registration);
    },
  );

  server.registerTool(
    "bus_send",
    {
      description: "Publish a direct or topic message on the agent service bus.",
      inputSchema: {
        topic: z.string().min(1),
        senderId: z.string().min(1),
        payload: z.unknown(),
        recipientId: z.string().optional(),
        correlationId: z.string().optional(),
      },
    },
    async ({ topic, senderId, payload, recipientId, correlationId }) => {
      const message = await runtime.bus.publish({
        topic,
        senderId,
        payload,
        ...(recipientId !== undefined ? { recipientId } : {}),
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
      return jsonContent(message);
    },
  );

  server.registerTool(
    "bus_poll",
    {
      description: "Poll for unacknowledged messages on the agent service bus.",
      inputSchema: {
        agentId: z.string().min(1),
        topic: z.string().optional(),
        limit: z.number().int().positive().max(100).optional(),
        autoAck: z.boolean().optional(),
      },
    },
    async ({ agentId, topic, limit, autoAck }) => {
      const messages = await runtime.bus.consume({
        agentId,
        ...(topic !== undefined ? { topic } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(autoAck !== undefined ? { autoAck } : {}),
      });
      return jsonContent({ messages });
    },
  );

  server.registerTool(
    "bus_wait",
    {
      description: "Long-poll for incoming messages on the agent service bus up to timeoutMs.",
      inputSchema: {
        agentId: z.string().min(1),
        topic: z.string().optional(),
        limit: z.number().int().positive().max(100).optional(),
        timeoutMs: z.number().int().min(0).max(60_000).optional(),
        autoAck: z.boolean().optional(),
      },
    },
    async ({ agentId, topic, limit, timeoutMs, autoAck }) => {
      const messages = await runtime.bus.waitForMessages({
        agentId,
        ...(topic !== undefined ? { topic } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        ...(autoAck !== undefined ? { autoAck } : {}),
      });
      return jsonContent({ messages });
    },
  );

  server.registerTool(
    "bus_task_create",
    {
      description: "Create a shared task/handoff item on the agent service bus.",
      inputSchema: {
        title: z.string().min(1),
        description: z.string(),
        createdBy: z.string().min(1),
        requiredCapabilities: z.array(z.string()).optional(),
        kbRefs: z.array(z.string()).optional(),
      },
    },
    async ({ title, description, createdBy, requiredCapabilities, kbRefs }) => {
      const task = await runtime.bus.createTask({
        title,
        description,
        createdBy,
        ...(requiredCapabilities !== undefined ? { requiredCapabilities } : {}),
        ...(kbRefs !== undefined ? { kbRefs } : {}),
      });
      return jsonContent(task);
    },
  );

  server.registerTool(
    "bus_task_claim",
    {
      description: "Atomically claim an open task from the shared handoff queue.",
      inputSchema: {
        taskId: z.string().min(1),
        agentId: z.string().min(1),
      },
    },
    async ({ taskId, agentId }) => {
      const task = await runtime.bus.claimTask(taskId, agentId);
      return jsonContent({ claimed: task !== undefined, task: task ?? null });
    },
  );

  server.registerTool(
    "bus_task_complete",
    {
      description: "Mark a task completed with an optional summary and KB entry references.",
      inputSchema: {
        taskId: z.string().min(1),
        agentId: z.string().min(1),
        resultSummary: z.string().optional(),
        kbRefs: z.array(z.string()).optional(),
      },
    },
    async ({ taskId, agentId, resultSummary, kbRefs }) => {
      const task = await runtime.bus.completeTask({
        taskId,
        agentId,
        ...(resultSummary !== undefined ? { resultSummary } : {}),
        ...(kbRefs !== undefined ? { kbRefs } : {}),
      });
      return jsonContent({ completed: task !== undefined, task: task ?? null });
    },
  );

  server.registerResource(
    "common-memory",
    "tsuyoi://memory/common",
    {
      title: "TsuyoiHub Common Init Memory",
      description: "Global common rules and progressive disclosure index",
      mimeType: "text/markdown",
    },
    async (uri) => {
      const kbTags = await runtime.kb.listTags();
      const result = await runtime.memory.bootstrap({}, { kbTags });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: result.mergedMarkdown,
          },
        ],
      };
    },
  );

  server.registerResource(
    "kb-entry",
    new ResourceTemplate("tsuyoi://kb/{id}", { list: undefined }),
    {
      title: "TsuyoiHub Knowledge Base Entry",
      description: "Read a specific knowledge base entry by ID",
      mimeType: "text/markdown",
    },
    async (uri, variables) => {
      const id = String(variables["id"] ?? "");
      const entry = await runtime.kb.getById(id);
      if (!entry) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/plain",
              text: `Knowledge base entry not found: ${id}`,
            },
          ],
        };
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: `# ${entry.title}\n\n${entry.content}`,
          },
        ],
      };
    },
  );

  return server;
}
