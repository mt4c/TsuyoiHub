import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SqliteStore } from "./types.js";

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS kb_entries (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'global',
  tags_json TEXT NOT NULL DEFAULT '[]',
  source_agent TEXT,
  content TEXT NOT NULL,
  file_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(
  id UNINDEXED,
  title,
  summary,
  tags,
  scope,
  content
);

CREATE TABLE IF NOT EXISTS bus_agents (
  agent_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT,
  repo TEXT,
  provider TEXT,
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  registered_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bus_messages (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  recipient_id TEXT,
  correlation_id TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bus_messages_topic ON bus_messages(topic, created_at);
CREATE INDEX IF NOT EXISTS idx_bus_messages_recipient ON bus_messages(recipient_id, created_at);

CREATE TABLE IF NOT EXISTS bus_message_acks (
  message_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  acked_at TEXT NOT NULL,
  PRIMARY KEY (message_id, agent_id),
  FOREIGN KEY (message_id) REFERENCES bus_messages(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bus_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_by TEXT NOT NULL,
  claimed_by TEXT,
  required_capabilities_json TEXT NOT NULL DEFAULT '[]',
  kb_refs_json TEXT NOT NULL DEFAULT '[]',
  result_summary TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bus_tasks_status ON bus_tasks(status, created_at);
`;

export class TsuyoiSqliteStore implements SqliteStore {
  readonly dbPath: string;
  private db: DatabaseSync | undefined;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async open(): Promise<void> {
    if (this.db) {
      return;
    }
    if (this.dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(SCHEMA_SQL);
  }

  async close(): Promise<void> {
    if (!this.db) {
      return;
    }
    this.db.close();
    this.db = undefined;
  }

  get connection(): DatabaseSync {
    if (!this.db) {
      throw new Error("TsuyoiSqliteStore is not open. Call open() first.");
    }
    return this.db;
  }
}
