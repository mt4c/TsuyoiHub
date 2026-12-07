import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import type { TsuyoiSqliteStore } from "../../storage/sqlite.js";
import type {
  AgentRegistration,
  AgentServiceBus,
  BusEvent,
  BusMessage,
  BusTask,
  BusTaskStatus,
  CompleteTaskInput,
  ConsumeOptions,
  CreateTaskInput,
  PublishInput,
  RegisterAgentInput,
  WaitMessagesOptions,
} from "./types.js";

interface AgentRow {
  agent_id: string;
  name: string;
  role: string | null;
  repo: string | null;
  provider: string | null;
  capabilities_json: string;
  registered_at: string;
  last_seen_at: string;
}

interface MessageRow {
  id: string;
  topic: string;
  sender_id: string;
  recipient_id: string | null;
  correlation_id: string | null;
  payload_json: string;
  created_at: string;
}

interface TaskRow {
  id: string;
  title: string;
  description: string;
  status: string;
  created_by: string;
  claimed_by: string | null;
  required_capabilities_json: string;
  kb_refs_json: string;
  result_summary: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function rowToAgent(row: AgentRow): AgentRegistration {
  return {
    agentId: row.agent_id,
    name: row.name,
    ...(row.role ? { role: row.role } : {}),
    ...(row.repo ? { repo: row.repo } : {}),
    ...(row.provider ? { provider: row.provider } : {}),
    capabilities: parseJsonArray(row.capabilities_json),
    registeredAt: row.registered_at,
    lastSeenAt: row.last_seen_at,
  };
}

function rowToMessage(row: MessageRow): BusMessage {
  let payload: unknown = null;
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    payload = row.payload_json;
  }
  return {
    id: row.id,
    topic: row.topic,
    senderId: row.sender_id,
    ...(row.recipient_id ? { recipientId: row.recipient_id } : {}),
    ...(row.correlation_id ? { correlationId: row.correlation_id } : {}),
    payload,
    createdAt: row.created_at,
  };
}

function rowToTask(row: TaskRow): BusTask {
  const status: BusTaskStatus =
    row.status === "claimed" || row.status === "completed" ? row.status : "open";
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status,
    createdBy: row.created_by,
    ...(row.claimed_by ? { claimedBy: row.claimed_by } : {}),
    requiredCapabilities: parseJsonArray(row.required_capabilities_json),
    kbRefs: parseJsonArray(row.kb_refs_json),
    ...(row.result_summary ? { resultSummary: row.result_summary } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.completed_at ? { completedAt: row.completed_at } : {}),
  };
}

export class SqliteAgentServiceBus implements AgentServiceBus {
  private readonly sqlite: TsuyoiSqliteStore;
  private readonly events = new EventEmitter();

  constructor(sqlite: TsuyoiSqliteStore) {
    this.sqlite = sqlite;
    this.events.setMaxListeners(100);
  }

  private emit(event: BusEvent): void {
    this.events.emit("event", event);
  }

  subscribe(listener: (event: BusEvent) => void): () => void {
    this.events.on("event", listener);
    return () => {
      this.events.off("event", listener);
    };
  }

  async registerAgent(input: RegisterAgentInput): Promise<AgentRegistration> {
    const db = this.sqlite.connection;
    const now = new Date().toISOString();
    const capabilities = input.capabilities ? [...input.capabilities] : [];

    db.prepare(
      `INSERT INTO bus_agents (agent_id, name, role, repo, provider, capabilities_json, registered_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(agent_id) DO UPDATE SET
         name = excluded.name,
         role = excluded.role,
         repo = excluded.repo,
         provider = excluded.provider,
         capabilities_json = excluded.capabilities_json,
         last_seen_at = excluded.last_seen_at`,
    ).run(
      input.agentId,
      input.name,
      input.role ?? null,
      input.repo ?? null,
      input.provider ?? null,
      JSON.stringify(capabilities),
      now,
      now,
    );

    const row = db
      .prepare("SELECT * FROM bus_agents WHERE agent_id = ?")
      .get(input.agentId) as unknown as AgentRow;
    const registration = rowToAgent(row);
    this.emit({ type: "agent.registered", data: registration });
    return registration;
  }

  async heartbeat(agentId: string): Promise<boolean> {
    const db = this.sqlite.connection;
    const result = db
      .prepare("UPDATE bus_agents SET last_seen_at = ? WHERE agent_id = ?")
      .run(new Date().toISOString(), agentId);
    return Number(result.changes) > 0;
  }

  async listAgents(): Promise<readonly AgentRegistration[]> {
    const db = this.sqlite.connection;
    const rows = db
      .prepare("SELECT * FROM bus_agents ORDER BY last_seen_at DESC")
      .all() as unknown as AgentRow[];
    return rows.map(rowToAgent);
  }

  async publish(input: PublishInput): Promise<BusMessage> {
    const db = this.sqlite.connection;
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const payloadJson = JSON.stringify(input.payload ?? null);

    db.prepare(
      `INSERT INTO bus_messages (id, topic, sender_id, recipient_id, correlation_id, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.topic,
      input.senderId,
      input.recipientId ?? null,
      input.correlationId ?? null,
      payloadJson,
      createdAt,
    );

    const message: BusMessage = {
      id,
      topic: input.topic,
      senderId: input.senderId,
      ...(input.recipientId !== undefined ? { recipientId: input.recipientId } : {}),
      ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      payload: input.payload,
      createdAt,
    };

    this.emit({ type: "message.published", data: message });
    return message;
  }

  async consume(options: ConsumeOptions): Promise<readonly BusMessage[]> {
    const db = this.sqlite.connection;
    const limit = options.limit ?? 20;

    const rows = options.topic
      ? (db
          .prepare(
            `SELECT m.* FROM bus_messages m
             WHERE m.topic = ?
               AND (m.recipient_id IS NULL OR m.recipient_id = ?)
               AND m.sender_id != ?
               AND NOT EXISTS (
                 SELECT 1 FROM bus_message_acks a
                 WHERE a.message_id = m.id AND a.agent_id = ?
               )
             ORDER BY m.created_at ASC
             LIMIT ?`,
          )
          .all(options.topic, options.agentId, options.agentId, options.agentId, limit) as unknown as MessageRow[])
      : (db
          .prepare(
            `SELECT m.* FROM bus_messages m
             WHERE (m.recipient_id IS NULL OR m.recipient_id = ?)
               AND m.sender_id != ?
               AND NOT EXISTS (
                 SELECT 1 FROM bus_message_acks a
                 WHERE a.message_id = m.id AND a.agent_id = ?
               )
             ORDER BY m.created_at ASC
             LIMIT ?`,
          )
          .all(options.agentId, options.agentId, options.agentId, limit) as unknown as MessageRow[]);

    const messages = rows.map(rowToMessage);

    if (options.autoAck) {
      for (const msg of messages) {
        await this.acknowledge(msg.id, options.agentId);
      }
    }

    return messages;
  }

  async waitForMessages(options: WaitMessagesOptions): Promise<readonly BusMessage[]> {
    const immediate = await this.consume(options);
    if (immediate.length > 0) {
      return immediate;
    }

    const timeoutMs = Math.max(0, options.timeoutMs ?? 15_000);
    if (timeoutMs === 0) {
      return [];
    }

    return new Promise<readonly BusMessage[]>((resolve) => {
      let settled = false;
      const finish = (messages: readonly BusMessage[]): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(messages);
      };

      const timer = setTimeout(() => {
        finish([]);
      }, timeoutMs);

      const unsubscribe = this.subscribe((event) => {
        if (event.type !== "message.published") {
          return;
        }
        const msg = event.data;
        if (msg.senderId === options.agentId) {
          return;
        }
        if (msg.recipientId && msg.recipientId !== options.agentId) {
          return;
        }
        if (options.topic && msg.topic !== options.topic) {
          return;
        }
        void this.consume(options).then((msgs) => {
          if (msgs.length > 0) {
            finish(msgs);
          }
        });
      });
    });
  }

  async acknowledge(messageId: string, agentId: string): Promise<void> {
    const db = this.sqlite.connection;
    db.prepare(
      `INSERT OR IGNORE INTO bus_message_acks (message_id, agent_id, acked_at)
       VALUES (?, ?, ?)`,
    ).run(messageId, agentId, new Date().toISOString());
  }

  async createTask(input: CreateTaskInput): Promise<BusTask> {
    const db = this.sqlite.connection;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const requiredCapabilities = input.requiredCapabilities ? [...input.requiredCapabilities] : [];
    const kbRefs = input.kbRefs ? [...input.kbRefs] : [];

    db.prepare(
      `INSERT INTO bus_tasks (
         id, title, description, status, created_by, required_capabilities_json, kb_refs_json, created_at, updated_at
       ) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.title,
      input.description,
      input.createdBy,
      JSON.stringify(requiredCapabilities),
      JSON.stringify(kbRefs),
      now,
      now,
    );

    const row = db.prepare("SELECT * FROM bus_tasks WHERE id = ?").get(id) as unknown as TaskRow;
    const task = rowToTask(row);
    this.emit({ type: "task.created", data: task });
    return task;
  }

  async listTasks(status?: BusTaskStatus): Promise<readonly BusTask[]> {
    const db = this.sqlite.connection;
    const rows = status
      ? (db
          .prepare("SELECT * FROM bus_tasks WHERE status = ? ORDER BY created_at DESC")
          .all(status) as unknown as TaskRow[])
      : (db
          .prepare("SELECT * FROM bus_tasks ORDER BY created_at DESC")
          .all() as unknown as TaskRow[]);
    return rows.map(rowToTask);
  }

  async claimTask(taskId: string, agentId: string): Promise<BusTask | undefined> {
    const db = this.sqlite.connection;
    const now = new Date().toISOString();
    const result = db
      .prepare(
        `UPDATE bus_tasks
         SET status = 'claimed', claimed_by = ?, updated_at = ?
         WHERE id = ? AND status = 'open'`,
      )
      .run(agentId, now, taskId);

    if (Number(result.changes) === 0) {
      return undefined;
    }

    const row = db.prepare("SELECT * FROM bus_tasks WHERE id = ?").get(taskId) as unknown as TaskRow;
    const task = rowToTask(row);
    this.emit({ type: "task.claimed", data: task });
    return task;
  }

  async completeTask(input: CompleteTaskInput): Promise<BusTask | undefined> {
    const db = this.sqlite.connection;
    const existing = db
      .prepare("SELECT * FROM bus_tasks WHERE id = ?")
      .get(input.taskId) as unknown as TaskRow | undefined;
    if (!existing || existing.status === "completed") {
      return undefined;
    }

    const mergedKbRefs = Array.from(
      new Set([...parseJsonArray(existing.kb_refs_json), ...(input.kbRefs ?? [])]),
    );
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE bus_tasks
       SET status = 'completed',
           claimed_by = COALESCE(claimed_by, ?),
           result_summary = ?,
           kb_refs_json = ?,
           updated_at = ?,
           completed_at = ?
       WHERE id = ? AND status != 'completed'`,
    ).run(
      input.agentId,
      input.resultSummary ?? null,
      JSON.stringify(mergedKbRefs),
      now,
      now,
      input.taskId,
    );

    const row = db.prepare("SELECT * FROM bus_tasks WHERE id = ?").get(input.taskId) as unknown as TaskRow;
    const task = rowToTask(row);
    this.emit({ type: "task.completed", data: task });
    return task;
  }
}
