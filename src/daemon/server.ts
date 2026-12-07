import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { BusTaskStatus } from "../domains/bus/index.js";
import { createTsuyoiMcpServer } from "../mcp/server.js";
import { TsuyoiHubRuntime } from "../runtime.js";
import type { DaemonOptions, DaemonStatus, HubDaemon } from "./index.js";

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function tokensEqual(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export class TsuyoiDaemon implements HubDaemon {
  readonly runtime: TsuyoiHubRuntime;
  private readonly host: string;
  private readonly requestedPort: number;
  private actualPort: number;
  private server: http.Server | undefined;
  private readonly sseClients = new Set<ServerResponse>();
  private unsubscribeBus: (() => void) | undefined;

  constructor(options: DaemonOptions) {
    this.runtime = new TsuyoiHubRuntime({ paths: options.paths });
    this.host = options.host ?? this.runtime.config.local.daemon.host;
    this.requestedPort = options.port ?? this.runtime.config.local.daemon.port;
    this.actualPort = this.requestedPort;
  }

  get token(): string {
    return this.runtime.config.local.daemon.token;
  }

  private get metadataPath(): string {
    return path.join(this.runtime.paths.runtimeDir, "daemon.json");
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const header = req.headers["authorization"];
    if (typeof header !== "string" || !header.startsWith("Bearer ")) {
      return false;
    }
    const provided = header.slice("Bearer ".length).trim();
    return tokensEqual(this.token, provided);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", `http://${this.host}:${this.actualPort}`);
    const pathname = url.pathname;

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        pid: process.pid,
        host: this.host,
        port: this.actualPort,
      });
      return;
    }

    if (!this.isAuthorized(req)) {
      sendJson(res, 401, { error: "Unauthorized: valid Bearer token required" });
      return;
    }

    if (pathname === "/mcp") {
      const parsedBody = method === "POST" ? await readJsonBody(req) : undefined;
      const mcpServer = createTsuyoiMcpServer(this.runtime);
      const transport = new StreamableHTTPServerTransport({});
      res.on("close", () => {
        void transport.close();
        void mcpServer.close();
      });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
      return;
    }

    if (method === "GET" && pathname === "/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      this.sseClients.add(res);
      req.on("close", () => {
        this.sseClients.delete(res);
      });
      return;
    }

    if (method === "GET" && pathname === "/api/memory/bootstrap") {
      const repo = url.searchParams.get("repo") ?? undefined;
      const role = url.searchParams.get("role") ?? undefined;
      const tags = url.searchParams.getAll("tag").filter(Boolean);
      const kbTags = await this.runtime.kb.listTags();
      const budget = this.runtime.config.portable.memory?.maxBootstrapChars;
      const result = await this.runtime.memory.bootstrap(
        {
          ...(repo !== undefined ? { repo } : {}),
          ...(role !== undefined ? { role } : {}),
          ...(tags.length > 0 ? { tags } : {}),
        },
        {
          ...(budget !== undefined ? { maxChars: budget } : {}),
          kbTags,
        },
      );
      sendJson(res, 200, result);
      return;
    }

    if (method === "GET" && pathname === "/api/kb/search") {
      const text = url.searchParams.get("q") ?? "";
      const scope = url.searchParams.get("scope") ?? undefined;
      const tags = url.searchParams.getAll("tag").filter(Boolean);
      const limitParam = url.searchParams.get("limit");
      const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
      const results = await this.runtime.kb.search({
        text,
        ...(scope !== undefined ? { scope } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(limit !== undefined && Number.isFinite(limit) && limit > 0 ? { limit } : {}),
      });
      sendJson(res, 200, { results });
      return;
    }

    if (method === "POST" && pathname === "/api/kb/upsert") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["title"] !== "string" || typeof body["content"] !== "string") {
        sendJson(res, 400, { error: "title and content strings are required" });
        return;
      }
      const entry = await this.runtime.kb.upsert({
        ...(typeof body["id"] === "string" ? { id: body["id"] } : {}),
        title: body["title"],
        content: body["content"],
        ...(typeof body["summary"] === "string" ? { summary: body["summary"] } : {}),
        ...(typeof body["scope"] === "string" ? { scope: body["scope"] } : {}),
        ...(Array.isArray(body["tags"])
          ? { tags: body["tags"].filter((t): t is string => typeof t === "string") }
          : {}),
        ...(typeof body["sourceAgent"] === "string" ? { sourceAgent: body["sourceAgent"] } : {}),
      });
      sendJson(res, 200, entry);
      return;
    }

    if (method === "GET" && pathname === "/api/bus/agents") {
      const agents = await this.runtime.bus.listAgents();
      sendJson(res, 200, { agents });
      return;
    }

    if (method === "POST" && pathname === "/api/bus/register") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["agentId"] !== "string" || typeof body["name"] !== "string") {
        sendJson(res, 400, { error: "agentId and name are required" });
        return;
      }
      const agent = await this.runtime.bus.registerAgent({
        agentId: body["agentId"],
        name: body["name"],
        ...(typeof body["role"] === "string" ? { role: body["role"] } : {}),
        ...(typeof body["repo"] === "string" ? { repo: body["repo"] } : {}),
        ...(typeof body["provider"] === "string" ? { provider: body["provider"] } : {}),
        ...(Array.isArray(body["capabilities"])
          ? { capabilities: body["capabilities"].filter((c): c is string => typeof c === "string") }
          : {}),
      });
      sendJson(res, 200, agent);
      return;
    }

    if (method === "POST" && pathname === "/api/bus/send") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["topic"] !== "string" || typeof body["senderId"] !== "string") {
        sendJson(res, 400, { error: "topic and senderId are required" });
        return;
      }
      const message = await this.runtime.bus.publish({
        topic: body["topic"],
        senderId: body["senderId"],
        payload: body["payload"],
        ...(typeof body["recipientId"] === "string" ? { recipientId: body["recipientId"] } : {}),
        ...(typeof body["correlationId"] === "string" ? { correlationId: body["correlationId"] } : {}),
      });
      sendJson(res, 200, message);
      return;
    }

    if (method === "POST" && pathname === "/api/bus/poll") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["agentId"] !== "string") {
        sendJson(res, 400, { error: "agentId is required" });
        return;
      }
      const messages = await this.runtime.bus.consume({
        agentId: body["agentId"],
        ...(typeof body["topic"] === "string" ? { topic: body["topic"] } : {}),
        ...(typeof body["limit"] === "number" ? { limit: body["limit"] } : {}),
        ...(typeof body["autoAck"] === "boolean" ? { autoAck: body["autoAck"] } : {}),
      });
      sendJson(res, 200, { messages });
      return;
    }

    if (method === "POST" && pathname === "/api/bus/wait") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["agentId"] !== "string") {
        sendJson(res, 400, { error: "agentId is required" });
        return;
      }
      const messages = await this.runtime.bus.waitForMessages({
        agentId: body["agentId"],
        ...(typeof body["topic"] === "string" ? { topic: body["topic"] } : {}),
        ...(typeof body["limit"] === "number" ? { limit: body["limit"] } : {}),
        ...(typeof body["timeoutMs"] === "number" ? { timeoutMs: body["timeoutMs"] } : {}),
        ...(typeof body["autoAck"] === "boolean" ? { autoAck: body["autoAck"] } : {}),
      });
      sendJson(res, 200, { messages });
      return;
    }

    if (method === "GET" && pathname === "/api/bus/tasks") {
      const rawStatus = url.searchParams.get("status");
      const status: BusTaskStatus | undefined =
        rawStatus === "open" || rawStatus === "claimed" || rawStatus === "completed"
          ? rawStatus
          : undefined;
      const tasks = await this.runtime.bus.listTasks(status);
      sendJson(res, 200, { tasks });
      return;
    }

    if (method === "POST" && pathname === "/api/bus/tasks") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["title"] !== "string" || typeof body["createdBy"] !== "string") {
        sendJson(res, 400, { error: "title and createdBy are required" });
        return;
      }
      const task = await this.runtime.bus.createTask({
        title: body["title"],
        description: typeof body["description"] === "string" ? body["description"] : "",
        createdBy: body["createdBy"],
        ...(Array.isArray(body["requiredCapabilities"])
          ? {
              requiredCapabilities: body["requiredCapabilities"].filter(
                (c): c is string => typeof c === "string",
              ),
            }
          : {}),
        ...(Array.isArray(body["kbRefs"])
          ? { kbRefs: body["kbRefs"].filter((r): r is string => typeof r === "string") }
          : {}),
      });
      sendJson(res, 200, task);
      return;
    }

    const claimMatch = /^\/api\/bus\/tasks\/([^/]+)\/claim$/.exec(pathname);
    if (method === "POST" && claimMatch?.[1]) {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["agentId"] !== "string") {
        sendJson(res, 400, { error: "agentId is required" });
        return;
      }
      const task = await this.runtime.bus.claimTask(decodeURIComponent(claimMatch[1]), body["agentId"]);
      sendJson(res, task ? 200 : 409, { claimed: task !== undefined, task: task ?? null });
      return;
    }

    const completeMatch = /^\/api\/bus\/tasks\/([^/]+)\/complete$/.exec(pathname);
    if (method === "POST" && completeMatch?.[1]) {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["agentId"] !== "string") {
        sendJson(res, 400, { error: "agentId is required" });
        return;
      }
      const task = await this.runtime.bus.completeTask({
        taskId: decodeURIComponent(completeMatch[1]),
        agentId: body["agentId"],
        ...(typeof body["resultSummary"] === "string" ? { resultSummary: body["resultSummary"] } : {}),
        ...(Array.isArray(body["kbRefs"])
          ? { kbRefs: body["kbRefs"].filter((r): r is string => typeof r === "string") }
          : {}),
      });
      sendJson(res, task ? 200 : 404, { completed: task !== undefined, task: task ?? null });
      return;
    }

    sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
  }

  async start(): Promise<DaemonStatus> {
    if (this.server) {
      return this.status();
    }

    await this.runtime.open();

    this.unsubscribeBus = this.runtime.bus.subscribe((event) => {
      const frame = `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
      for (const client of this.sseClients) {
        client.write(frame);
      }
    });

    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res).catch((err: unknown) => {
        if (!res.headersSent) {
          const message = err instanceof Error ? err.message : String(err);
          sendJson(res, 500, { error: message });
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.requestedPort, this.host, () => {
        server.off("error", reject);
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    this.actualPort = address.port;
    this.server = server;

    fs.mkdirSync(this.runtime.paths.runtimeDir, { recursive: true });
    fs.writeFileSync(
      this.metadataPath,
      JSON.stringify(
        {
          pid: process.pid,
          host: this.host,
          port: this.actualPort,
          startedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      "utf8",
    );

    return this.status();
  }

  async stop(): Promise<void> {
    if (this.unsubscribeBus) {
      this.unsubscribeBus();
      this.unsubscribeBus = undefined;
    }

    for (const client of this.sseClients) {
      client.end();
    }
    this.sseClients.clear();

    if (this.server) {
      const server = this.server;
      this.server = undefined;
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }

    if (fs.existsSync(this.metadataPath)) {
      fs.unlinkSync(this.metadataPath);
    }

    await this.runtime.close();
  }

  async status(): Promise<DaemonStatus> {
    return {
      running: this.server !== undefined,
      host: this.host,
      port: this.actualPort,
      ...(this.server !== undefined ? { pid: process.pid } : {}),
    };
  }
}
