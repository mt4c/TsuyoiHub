import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  saveLocalConfig,
  savePortableConfig,
  validatePort,
} from "../config/config.js";
import type { BusTaskStatus } from "../domains/bus/index.js";
import type { MemoryScope } from "../domains/memory/index.js";
import { SecretKbAuthError, SecretKbLockedError } from "../domains/secret-kb/index.js";
import {
  collectHubInsights,
  normalizeMetricsWindow,
  type LogLevel,
  type MetricKind,
} from "../observability/index.js";
import { createTsuyoiMcpServer } from "../mcp/server.js";
import { TsuyoiHubRuntime } from "../runtime.js";
import {
  createSystemTray,
  type SystemTrayOptions,
  type TrayController,
} from "../tray/index.js";
import { renderManagementUiHtml } from "../ui/index.js";
import type { DaemonOptions, DaemonStatus, HubDaemon } from "./index.js";

const SESSION_COOKIE_NAME = "tsuyoi_token";

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) {
    return result;
  }
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) {
      continue;
    }
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key.length > 0) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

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

function classifyRequestMetric(pathname: string): { kind: MetricKind; normalizedPath: string } {
  const normalizedPath = pathname
    .replace(/^\/api\/kb\/[^/]+$/, "/api/kb/:id")
    .replace(/^\/api\/secret-kb\/[^/]+$/, (m) =>
      ["/api/secret-kb/status", "/api/secret-kb/init", "/api/secret-kb/unlock", "/api/secret-kb/lock", "/api/secret-kb/search", "/api/secret-kb/upsert", "/api/secret-kb/change-password"].includes(m)
        ? m
        : "/api/secret-kb/:id",
    )
    .replace(/^\/api\/bus\/tasks\/[^/]+\/(claim|complete)$/, "/api/bus/tasks/:id/$1");

  if (pathname === "/mcp") return { kind: "mcp", normalizedPath };
  if (pathname.startsWith("/api/secret-kb")) return { kind: "secret_kb", normalizedPath };
  if (pathname.startsWith("/api/kb")) return { kind: "kb", normalizedPath };
  if (pathname.startsWith("/api/memory")) return { kind: "memory", normalizedPath };
  if (pathname.startsWith("/api/bus")) return { kind: "bus", normalizedPath };
  return { kind: "http", normalizedPath };
}

export class TsuyoiDaemon implements HubDaemon {
  readonly runtime: TsuyoiHubRuntime;
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly trayEnabled: boolean;
  private readonly onQuitRequested: (() => void) | undefined;
  private readonly trayFactory: (options: SystemTrayOptions) => TrayController;
  private actualPort: number;
  private server: http.Server | undefined;
  private tray: TrayController | undefined;
  private readonly sseClients = new Set<ServerResponse>();
  private unsubscribeBus: (() => void) | undefined;
  private readonly startedAtMs = Date.now();

  constructor(options: DaemonOptions) {
    this.runtime = new TsuyoiHubRuntime({ paths: options.paths });
    this.host = options.host ?? this.runtime.config.local.daemon.host;
    this.requestedPort = options.port ?? this.runtime.config.local.daemon.port;
    this.trayEnabled = options.tray === true;
    this.onQuitRequested = options.onQuitRequested;
    this.trayFactory = options.trayFactory ?? createSystemTray;
    this.actualPort = this.requestedPort;
  }

  get webUiUrl(): string {
    return `http://${this.host}:${this.actualPort}/`;
  }

  get token(): string {
    return this.runtime.config.local.daemon.token;
  }

  private get metadataPath(): string {
    return path.join(this.runtime.paths.runtimeDir, "daemon.json");
  }

  private isAllowedOrigin(req: IncomingMessage): boolean {
    const origin = req.headers["origin"];
    if (typeof origin !== "string" || origin.length === 0) {
      return true;
    }
    const allowed = new Set([
      `http://${this.host}:${this.actualPort}`,
      `http://localhost:${this.actualPort}`,
      `http://127.0.0.1:${this.actualPort}`,
    ]);
    return allowed.has(origin);
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const header = req.headers["authorization"];
    if (typeof header === "string" && header.startsWith("Bearer ")) {
      const provided = header.slice("Bearer ".length).trim();
      return tokensEqual(this.token, provided);
    }

    const cookies = parseCookies(req.headers["cookie"]);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (typeof cookieToken === "string" && tokensEqual(this.token, cookieToken)) {
      const method = (req.method ?? "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD" && !this.isAllowedOrigin(req)) {
        return false;
      }
      return true;
    }

    return false;
  }

  private writeMetadata(): void {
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
  }

  private createHttpServer(): http.Server {
    return http.createServer((req, res) => {
      const startedAt = performance.now();
      const method = (req.method ?? "GET").toUpperCase();
      let pathname = "/";
      try {
        pathname = new URL(req.url ?? "/", `http://${this.host}:${this.actualPort}`).pathname;
      } catch {
        pathname = req.url ?? "/";
      }

      if (pathname !== "/events") {
        res.once("finish", () => {
          const durationMs = performance.now() - startedAt;
          const statusCode = res.statusCode;
          const { kind, normalizedPath } = classifyRequestMetric(pathname);
          this.runtime.observability.metrics.record({
            kind,
            name: `${method} ${normalizedPath}`,
            method,
            statusCode,
            ok: statusCode < 400,
            durationMs,
          });
          if (
            !(
              method === "GET" &&
              (pathname === "/api/logs" || pathname === "/api/metrics" || pathname === "/api/insights")
            )
          ) {
            const level: LogLevel =
              statusCode >= 500 ? "error" : statusCode >= 400 ? "warn" : "info";
            this.runtime.observability.logger.log({
              level,
              source: "http",
              message: `${method} ${normalizedPath} -> ${statusCode}`,
              method,
              path: normalizedPath,
              statusCode,
              durationMs,
            });
          }
        });
      }

      void this.handleRequest(req, res).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.runtime.observability.logger.error("http", `Unhandled error on ${method} ${pathname}: ${message}`, {
          method,
          path: pathname,
          statusCode: 500,
        });
        if (!res.headersSent) {
          sendJson(res, 500, { error: message });
        }
      });
    });
  }

  /**
   * Safely binds a new HTTP server on `newPort` before closing the previous one,
   * so an EADDRINUSE error leaves the currently running server untouched.
   */
  private async rebindPort(newPort: number): Promise<http.Server> {
    const nextServer = this.createHttpServer();
    await new Promise<void>((resolve, reject) => {
      nextServer.once("error", reject);
      nextServer.listen(newPort, this.host, () => {
        nextServer.off("error", reject);
        resolve();
      });
    });

    const address = nextServer.address() as AddressInfo;
    const oldServer = this.server;
    this.server = nextServer;
    this.actualPort = address.port;
    this.writeMetadata();
    this.tray?.updateUrl(this.webUiUrl);

    return oldServer ?? nextServer;
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", `http://${this.host}:${this.actualPort}`);
    const pathname = url.pathname;

    if (method === "GET" && (pathname === "/" || pathname === "/ui" || pathname === "/ui/")) {
      const html = renderManagementUiHtml();
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-length": Buffer.byteLength(html),
        "cache-control": "no-store",
        "set-cookie": `${SESSION_COOKIE_NAME}=${encodeURIComponent(this.token)}; HttpOnly; SameSite=Strict; Path=/`,
      });
      res.end(html);
      return;
    }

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

    if (method === "GET" && pathname === "/api/settings") {
      sendJson(res, 200, {
        daemon: {
          host: this.host,
          port: this.runtime.config.local.daemon.port,
          activePort: this.actualPort,
          pid: process.pid,
        },
        memory: {
          maxBootstrapChars: this.runtime.config.portable.memory?.maxBootstrapChars ?? 16_000,
        },
        paths: {
          homeDir: this.runtime.paths.root,
          configPath: this.runtime.paths.configPath,
          localConfigPath: this.runtime.paths.localConfigPath,
        },
      });
      return;
    }

    if (method === "PUT" && pathname === "/api/settings") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      const rawPort = body["port"];
      const rawMaxChars = body["maxBootstrapChars"];
      const applyNow = body["applyNow"] !== false;

      let validatedPort: number | undefined;
      if (rawPort !== undefined) {
        if (typeof rawPort !== "number") {
          sendJson(res, 400, { error: "port must be a number between 1024 and 65535" });
          return;
        }
        try {
          validatedPort = validatePort(rawPort);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
          return;
        }
      }

      if (
        rawMaxChars !== undefined &&
        (typeof rawMaxChars !== "number" ||
          !Number.isInteger(rawMaxChars) ||
          rawMaxChars < 500 ||
          rawMaxChars > 200_000)
      ) {
        sendJson(res, 400, { error: "maxBootstrapChars must be an integer between 500 and 200000" });
        return;
      }

      const previousServer = this.server;
      let rebound = false;
      if (validatedPort !== undefined && applyNow && validatedPort !== this.actualPort) {
        try {
          await this.rebindPort(validatedPort);
          rebound = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sendJson(res, 409, { error: `Could not bind to port ${validatedPort}: ${msg}` });
          return;
        }
      }

      if (validatedPort !== undefined) {
        saveLocalConfig(this.runtime.paths, { port: validatedPort });
      }
      if (typeof rawMaxChars === "number") {
        savePortableConfig(this.runtime.paths, { maxBootstrapChars: rawMaxChars });
      }
      this.runtime.reloadConfig();

      const payload = {
        saved: true,
        rebound,
        redirectUrl: `http://${this.host}:${this.actualPort}/`,
        daemon: {
          host: this.host,
          port: this.runtime.config.local.daemon.port,
          activePort: this.actualPort,
          pid: process.pid,
        },
        memory: {
          maxBootstrapChars: this.runtime.config.portable.memory?.maxBootstrapChars ?? 16_000,
        },
      };

      if (rebound && previousServer && previousServer !== this.server) {
        res.once("finish", () => {
          previousServer.close();
        });
      }

      sendJson(res, 200, payload);
      return;
    }

    if (method === "GET" && pathname === "/api/memory") {
      const entries = await this.runtime.memory.listAll();
      sendJson(res, 200, { entries });
      return;
    }

    if (method === "POST" && pathname === "/api/memory") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (
        typeof body["id"] !== "string" ||
        body["id"].trim().length === 0 ||
        typeof body["title"] !== "string" ||
        typeof body["content"] !== "string"
      ) {
        sendJson(res, 400, { error: "id, title, and content strings are required" });
        return;
      }
      const rawScope = body["scope"];
      const scope: MemoryScope =
        rawScope === "global" || rawScope === "project" || rawScope === "role"
          ? rawScope
          : "global";
      const priority =
        typeof body["priority"] === "number" && Number.isFinite(body["priority"])
          ? body["priority"]
          : 80;
      const tags = Array.isArray(body["tags"])
        ? body["tags"].filter((t): t is string => typeof t === "string")
        : [];

      const saved = await this.runtime.memory.upsert({
        id: body["id"].trim(),
        title: body["title"].trim(),
        scope,
        tags,
        content: body["content"],
        priority,
        updatedAt: new Date().toISOString(),
      });
      sendJson(res, 200, saved);
      return;
    }

    if (method === "DELETE" && pathname === "/api/memory") {
      const id = url.searchParams.get("id");
      if (!id) {
        sendJson(res, 400, { error: "id query parameter is required" });
        return;
      }
      const deleted = await this.runtime.memory.remove(id);
      sendJson(res, deleted ? 200 : 404, { deleted, id });
      return;
    }

    if (method === "POST" && pathname === "/api/kb/reindex") {
      const indexed = await this.runtime.kb.reindex();
      sendJson(res, 200, { indexed });
      return;
    }

    const kbDeleteMatch = /^\/api\/kb\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && kbDeleteMatch?.[1]) {
      const id = decodeURIComponent(kbDeleteMatch[1]);
      const deleted = await this.runtime.kb.remove(id);
      sendJson(res, deleted ? 200 : 404, { deleted, id });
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
      if (text.trim().length > 0) {
        for (const item of results.slice(0, 5)) {
          this.runtime.observability.metrics.record({
            kind: "kb",
            name: "kb.hit",
            ok: true,
            durationMs: 0,
            resourceId: item.entry.id,
            resourceTitle: item.entry.title,
          });
        }
      }
      sendJson(res, 200, { results });
      return;
    }

    // --- Secret KB (password-protected AES-256-GCM vault) ---
    if (method === "GET" && pathname === "/api/secret-kb/status") {
      sendJson(res, 200, this.runtime.secretKb.getStatus());
      return;
    }

    if (method === "POST" && pathname === "/api/secret-kb/init") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["password"] !== "string") {
        sendJson(res, 400, { error: "password string is required" });
        return;
      }
      try {
        const autoLockMinutes =
          typeof body["autoLockMinutes"] === "number" ? body["autoLockMinutes"] : undefined;
        const status = await this.runtime.secretKb.initialize(body["password"], {
          ...(autoLockMinutes !== undefined ? { autoLockMinutes } : {}),
        });
        this.runtime.observability.logger.info("secret-kb", "Secret KB vault initialized and unlocked");
        sendJson(res, 200, status);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/secret-kb/unlock") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["password"] !== "string") {
        sendJson(res, 400, { error: "password string is required" });
        return;
      }
      try {
        const autoLockMinutes =
          typeof body["autoLockMinutes"] === "number" ? body["autoLockMinutes"] : undefined;
        const status = await this.runtime.secretKb.unlock(body["password"], {
          ...(autoLockMinutes !== undefined ? { autoLockMinutes } : {}),
        });
        this.runtime.observability.logger.info("secret-kb", "Secret KB unlocked");
        sendJson(res, 200, status);
      } catch (err) {
        if (err instanceof SecretKbAuthError) {
          this.runtime.observability.logger.warn("secret-kb", "Failed Secret KB unlock attempt");
          sendJson(res, 401, { error: err.message });
          return;
        }
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/secret-kb/lock") {
      const status = this.runtime.secretKb.lock();
      this.runtime.observability.logger.info("secret-kb", "Secret KB locked");
      sendJson(res, 200, status);
      return;
    }

    if (method === "POST" && pathname === "/api/secret-kb/change-password") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["currentPassword"] !== "string" || typeof body["newPassword"] !== "string") {
        sendJson(res, 400, { error: "currentPassword and newPassword strings are required" });
        return;
      }
      try {
        const status = await this.runtime.secretKb.changePassword(
          body["currentPassword"],
          body["newPassword"],
        );
        this.runtime.observability.logger.info("secret-kb", "Secret KB password changed");
        sendJson(res, 200, status);
      } catch (err) {
        if (err instanceof SecretKbAuthError) {
          sendJson(res, 401, { error: err.message });
          return;
        }
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (method === "GET" && pathname === "/api/secret-kb/search") {
      const text = url.searchParams.get("q") ?? "";
      const scope = url.searchParams.get("scope") ?? undefined;
      const tags = url.searchParams.getAll("tag").filter(Boolean);
      const limitParam = url.searchParams.get("limit");
      const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
      try {
        const results = await this.runtime.secretKb.search({
          text,
          ...(scope !== undefined ? { scope } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(limit !== undefined && Number.isFinite(limit) && limit > 0 ? { limit } : {}),
        });
        sendJson(res, 200, { results });
      } catch (err) {
        if (err instanceof SecretKbLockedError) {
          sendJson(res, 423, { locked: true, error: err.message });
          return;
        }
        throw err;
      }
      return;
    }

    if (method === "POST" && pathname === "/api/secret-kb/upsert") {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if (typeof body["title"] !== "string" || typeof body["content"] !== "string") {
        sendJson(res, 400, { error: "title and content strings are required" });
        return;
      }
      try {
        const entry = await this.runtime.secretKb.upsert({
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
      } catch (err) {
        if (err instanceof SecretKbLockedError) {
          sendJson(res, 423, { locked: true, error: err.message });
          return;
        }
        throw err;
      }
      return;
    }

    const secretKbDeleteMatch = /^\/api\/secret-kb\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && secretKbDeleteMatch?.[1]) {
      const id = decodeURIComponent(secretKbDeleteMatch[1]);
      try {
        const deleted = await this.runtime.secretKb.remove(id);
        sendJson(res, deleted ? 200 : 404, { deleted, id });
      } catch (err) {
        if (err instanceof SecretKbLockedError) {
          sendJson(res, 423, { locked: true, error: err.message });
          return;
        }
        throw err;
      }
      return;
    }

    // --- Observability: Usage/Latency Metrics, Insights & Auto-Rotating Logs ---
    if (method === "GET" && pathname === "/api/metrics") {
      const window = normalizeMetricsWindow(url.searchParams.get("window"));
      const summary = this.runtime.observability.metrics.getSummary(window);
      sendJson(res, 200, summary);
      return;
    }

    if (method === "GET" && pathname === "/api/insights") {
      const window = normalizeMetricsWindow(url.searchParams.get("window") ?? "30d");
      const insights = await collectHubInsights(this.runtime, {
        window,
        sseClients: this.sseClients.size,
        startedAtMs: this.startedAtMs,
      });
      sendJson(res, 200, insights);
      return;
    }

    if (method === "GET" && pathname === "/api/logs") {
      const rawLevel = url.searchParams.get("level");
      const level: LogLevel | undefined =
        rawLevel === "debug" || rawLevel === "info" || rawLevel === "warn" || rawLevel === "error"
          ? rawLevel
          : undefined;
      const source = url.searchParams.get("source") ?? undefined;
      const search = url.searchParams.get("search") ?? undefined;
      const limitParam = url.searchParams.get("limit");
      const limit = limitParam ? Number.parseInt(limitParam, 10) : 100;
      const logs = this.runtime.observability.logger.queryLogs({
        ...(level !== undefined ? { level } : {}),
        ...(source !== undefined && source.length > 0 ? { source } : {}),
        ...(search !== undefined && search.length > 0 ? { search } : {}),
        ...(Number.isFinite(limit) && limit > 0 ? { limit } : {}),
      });
      sendJson(res, 200, {
        logs,
        retention: this.runtime.observability.logger.getRetentionStats(),
      });
      return;
    }

    if (method === "POST" && pathname === "/api/observability/prune") {
      const result = this.runtime.observability.pruneNow();
      this.runtime.observability.logger.info(
        "observability",
        `Retention prune ran (deleted ${result.prunedLogFiles} log files, ${result.prunedMetricFiles} metric files)`,
      );
      sendJson(res, 200, result);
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

    const server = this.createHttpServer();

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
    this.writeMetadata();
    this.runtime.observability.logger.info(
      "daemon",
      `TsuyoiHub daemon listening on http://${this.host}:${this.actualPort}/`,
    );

    if (this.trayEnabled) {
      this.tray = this.trayFactory({
        url: this.webUiUrl,
        ...(this.onQuitRequested ? { onQuit: this.onQuitRequested } : {}),
      });
      await this.tray.start();
    }

    return this.status();
  }

  async stop(): Promise<void> {
    if (this.tray) {
      const tray = this.tray;
      this.tray = undefined;
      await tray.stop();
    }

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
