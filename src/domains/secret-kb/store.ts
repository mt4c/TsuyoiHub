import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { slugifyId } from "../../storage/frontmatter.js";
import type {
  KnowledgeEntry,
  KnowledgeSearchQuery,
  KnowledgeSearchResult,
  KnowledgeUpsertInput,
} from "../kb/types.js";
import {
  SecretKbAuthError,
  SecretKbLockedError,
  type SecretKbStatus,
  type SecretKbUnlockOptions,
  type SecretKnowledgeBaseStore,
} from "./types.js";

const VAULT_FILENAME = "vault.json";
const ENTRY_SUFFIX = ".enc.json";
const VERIFIER_PLAINTEXT = "tsuyoihub-secret-kb-v1";
const VERIFIER_AAD = "tsuyoihub:vault-verifier:v1";
const DEFAULT_AUTO_LOCK_MINUTES = 15;
const MIN_PASSWORD_LENGTH = 6;

const SCRYPT_PARAMS = {
  N: 16_384,
  r: 8,
  p: 1,
  keyLen: 32,
} as const;

interface EncryptedBlob {
  readonly iv: string;
  readonly tag: string;
  readonly ciphertext: string;
}

interface VaultMetadata {
  readonly version: 1;
  readonly kdf: "scrypt";
  readonly kdfParams: {
    readonly N: number;
    readonly r: number;
    readonly p: number;
    readonly keyLen: number;
  };
  readonly salt: string;
  readonly verifier: EncryptedBlob;
  readonly createdAt: string;
  readonly updatedAt: string;
}

interface EncryptedEntryFile extends EncryptedBlob {
  readonly version: 1;
  readonly id: string;
}

interface SecretKbRow {
  id: string;
  title: string;
  summary: string;
  scope: string;
  tags_json: string;
  source_agent: string | null;
  content: string;
  created_at: string;
  updated_at: string;
}

interface SecretKbSearchRow extends SecretKbRow {
  score: number;
  snippet: string | null;
}

const MEMORY_SCHEMA_SQL = `
CREATE TABLE secret_kb_entries (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'global',
  tags_json TEXT NOT NULL DEFAULT '[]',
  source_agent TEXT,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE secret_kb_fts USING fts5(
  id UNINDEXED,
  title,
  summary,
  tags,
  scope,
  content
);
`;

function validatePassword(password: string, label = "Password"): void {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`${label} must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }
}

function normalizeAutoLockMinutes(minutes: number | undefined, fallback: number): number {
  if (minutes === undefined) {
    return fallback;
  }
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
    throw new Error("autoLockMinutes must be a number between 0 and 1440.");
  }
  return Math.floor(minutes);
}

function deriveKey(
  password: string,
  saltHex: string,
  params: VaultMetadata["kdfParams"] = SCRYPT_PARAMS,
): Buffer {
  return crypto.scryptSync(password, Buffer.from(saltHex, "hex"), params.keyLen, {
    N: params.N,
    r: params.r,
    p: params.p,
  });
}

function encryptUtf8(plaintext: string, key: Buffer, aad: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("hex"),
    tag: tag.toString("hex"),
    ciphertext: encrypted.toString("hex"),
  };
}

function decryptUtf8(blob: EncryptedBlob, key: Buffer, aad: string): string {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "hex"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(blob.tag, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

function buildFtsMatchQuery(rawText: string): string | undefined {
  const tokens = rawText
    .replace(/["'()*^:;,/\\]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) {
    return undefined;
  }
  return tokens.map((token) => `"${token}"*`).join(" AND ");
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function rowToEntry(row: SecretKbRow): KnowledgeEntry {
  let tags: string[] = [];
  try {
    tags = toStringArray(JSON.parse(row.tags_json));
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    title: row.title,
    ...(row.summary.length > 0 ? { summary: row.summary } : {}),
    scope: row.scope,
    content: row.content,
    tags,
    ...(row.source_agent ? { sourceAgent: row.source_agent } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Password-protected Secret Knowledge Base.
 *
 * - Entries are encrypted at rest with AES-256-GCM using a scrypt-derived key.
 * - Encrypted files (`*.enc.json` + `vault.json`) are safe to sync via Git.
 * - Plaintext is NEVER written to disk or `state.db`; while unlocked, entries are
 *   indexed in an ephemeral `:memory:` SQLite FTS5 database that is destroyed on lock.
 */
export class EncryptedSecretKnowledgeBaseStore implements SecretKnowledgeBaseStore {
  readonly secretKbDir: string;
  private key: Buffer | undefined;
  private memDb: DatabaseSync | undefined;
  private autoLockMinutes = DEFAULT_AUTO_LOCK_MINUTES;
  private unlockedAt: string | undefined;
  private expiresAt: string | undefined;
  private autoLockTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(secretKbDir: string) {
    this.secretKbDir = secretKbDir;
  }

  private get vaultPath(): string {
    return path.join(this.secretKbDir, VAULT_FILENAME);
  }

  private entryFilePath(id: string): string {
    const safeId = slugifyId(id);
    if (!safeId || safeId.includes("/") || safeId.includes("\\") || safeId.includes("..")) {
      throw new Error(`Invalid Secret KB entry id: ${id}`);
    }
    return path.join(this.secretKbDir, `${safeId}${ENTRY_SUFFIX}`);
  }

  private listEncryptedEntryFiles(): string[] {
    if (!fs.existsSync(this.secretKbDir)) {
      return [];
    }
    return fs
      .readdirSync(this.secretKbDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(ENTRY_SUFFIX))
      .map((entry) => path.join(this.secretKbDir, entry.name))
      .sort((a, b) => a.localeCompare(b));
  }

  private readVault(): VaultMetadata | undefined {
    if (!fs.existsSync(this.vaultPath)) {
      return undefined;
    }
    const raw = fs.readFileSync(this.vaultPath, "utf8");
    return JSON.parse(raw) as VaultMetadata;
  }

  private writeVault(vault: VaultMetadata): void {
    fs.mkdirSync(this.secretKbDir, { recursive: true });
    fs.writeFileSync(this.vaultPath, `${JSON.stringify(vault, null, 2)}\n`, "utf8");
  }

  private clearAutoLockTimer(): void {
    if (this.autoLockTimer) {
      clearTimeout(this.autoLockTimer);
      this.autoLockTimer = undefined;
    }
    this.expiresAt = undefined;
  }

  private scheduleAutoLock(): void {
    this.clearAutoLockTimer();
    if (!this.key || this.autoLockMinutes <= 0) {
      return;
    }
    const delayMs = this.autoLockMinutes * 60_000;
    this.expiresAt = new Date(Date.now() + delayMs).toISOString();
    this.autoLockTimer = setTimeout(() => {
      this.lock();
    }, delayMs);
    this.autoLockTimer.unref();
  }

  private requireUnlocked(): { key: Buffer; db: DatabaseSync } {
    if (!this.key || !this.memDb) {
      throw new SecretKbLockedError();
    }
    this.scheduleAutoLock();
    return { key: this.key, db: this.memDb };
  }

  private indexInMemory(db: DatabaseSync, entry: KnowledgeEntry): void {
    const summary = entry.summary ?? "";
    const tagsJson = JSON.stringify([...entry.tags]);
    const tagsText = entry.tags.join(" ");

    db.prepare(
      `INSERT INTO secret_kb_entries (id, title, summary, scope, tags_json, source_agent, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         summary = excluded.summary,
         scope = excluded.scope,
         tags_json = excluded.tags_json,
         source_agent = excluded.source_agent,
         content = excluded.content,
         updated_at = excluded.updated_at`,
    ).run(
      entry.id,
      entry.title,
      summary,
      entry.scope,
      tagsJson,
      entry.sourceAgent ?? null,
      entry.content,
      entry.createdAt,
      entry.updatedAt,
    );

    db.prepare("DELETE FROM secret_kb_fts WHERE id = ?").run(entry.id);
    db.prepare(
      `INSERT INTO secret_kb_fts (id, title, summary, tags, scope, content)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(entry.id, entry.title, summary, tagsText, entry.scope, entry.content);
  }

  private writeEncryptedEntry(entry: KnowledgeEntry, key: Buffer): void {
    fs.mkdirSync(this.secretKbDir, { recursive: true });
    const aad = `entry:${entry.id}`;
    const blob = encryptUtf8(JSON.stringify(entry), key, aad);
    const payload: EncryptedEntryFile = {
      version: 1,
      id: entry.id,
      ...blob,
    };
    fs.writeFileSync(this.entryFilePath(entry.id), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }

  getStatus(): SecretKbStatus {
    const initialized = fs.existsSync(this.vaultPath);
    const unlocked = Boolean(this.key && this.memDb);
    const entryCount = this.listEncryptedEntryFiles().length;
    return {
      initialized,
      unlocked,
      entryCount,
      autoLockMinutes: this.autoLockMinutes,
      ...(unlocked && this.unlockedAt ? { unlockedAt: this.unlockedAt } : {}),
      ...(unlocked && this.expiresAt ? { expiresAt: this.expiresAt } : {}),
    };
  }

  async initialize(password: string, options: SecretKbUnlockOptions = {}): Promise<SecretKbStatus> {
    if (fs.existsSync(this.vaultPath)) {
      throw new Error("Secret KB is already initialized. Unlock it with your password instead.");
    }
    validatePassword(password);
    this.autoLockMinutes = normalizeAutoLockMinutes(options.autoLockMinutes, this.autoLockMinutes);

    const salt = crypto.randomBytes(32).toString("hex");
    const derivedKey = deriveKey(password, salt, SCRYPT_PARAMS);
    const verifier = encryptUtf8(VERIFIER_PLAINTEXT, derivedKey, VERIFIER_AAD);
    const now = new Date().toISOString();

    this.writeVault({
      version: 1,
      kdf: "scrypt",
      kdfParams: { ...SCRYPT_PARAMS },
      salt,
      verifier,
      createdAt: now,
      updatedAt: now,
    });

    this.lock();
    this.key = derivedKey;
    this.memDb = new DatabaseSync(":memory:");
    this.memDb.exec(MEMORY_SCHEMA_SQL);
    this.unlockedAt = now;
    this.scheduleAutoLock();
    return this.getStatus();
  }

  async unlock(password: string, options: SecretKbUnlockOptions = {}): Promise<SecretKbStatus> {
    const vault = this.readVault();
    if (!vault) {
      throw new Error("Secret KB is not initialized yet. Initialize it with a password first.");
    }
    if (typeof password !== "string" || password.length === 0) {
      throw new SecretKbAuthError();
    }

    const derivedKey = deriveKey(password, vault.salt, vault.kdfParams);
    try {
      const verified = decryptUtf8(vault.verifier, derivedKey, VERIFIER_AAD);
      if (verified !== VERIFIER_PLAINTEXT) {
        derivedKey.fill(0);
        throw new SecretKbAuthError();
      }
    } catch {
      derivedKey.fill(0);
      throw new SecretKbAuthError();
    }

    const memDb = new DatabaseSync(":memory:");
    memDb.exec(MEMORY_SCHEMA_SQL);

    for (const filePath of this.listEncryptedEntryFiles()) {
      const raw = fs.readFileSync(filePath, "utf8");
      const encrypted = JSON.parse(raw) as EncryptedEntryFile;
      const plaintext = decryptUtf8(encrypted, derivedKey, `entry:${encrypted.id}`);
      const entry = JSON.parse(plaintext) as KnowledgeEntry;
      this.indexInMemory(memDb, entry);
    }

    this.lock();
    this.autoLockMinutes = normalizeAutoLockMinutes(options.autoLockMinutes, this.autoLockMinutes);
    this.key = derivedKey;
    this.memDb = memDb;
    this.unlockedAt = new Date().toISOString();
    this.scheduleAutoLock();
    return this.getStatus();
  }

  lock(): SecretKbStatus {
    this.clearAutoLockTimer();
    if (this.key) {
      this.key.fill(0);
      this.key = undefined;
    }
    if (this.memDb) {
      this.memDb.close();
      this.memDb = undefined;
    }
    this.unlockedAt = undefined;
    return this.getStatus();
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<SecretKbStatus> {
    validatePassword(newPassword, "New password");
    const vault = this.readVault();
    if (!vault) {
      throw new Error("Secret KB is not initialized yet.");
    }

    const wasUnlocked = Boolean(this.key && this.memDb);
    const oldKey = deriveKey(currentPassword, vault.salt, vault.kdfParams);
    try {
      const verified = decryptUtf8(vault.verifier, oldKey, VERIFIER_AAD);
      if (verified !== VERIFIER_PLAINTEXT) {
        throw new SecretKbAuthError("Current password is incorrect.");
      }
    } catch {
      oldKey.fill(0);
      throw new SecretKbAuthError("Current password is incorrect.");
    }

    const decryptedEntries: KnowledgeEntry[] = [];
    try {
      for (const filePath of this.listEncryptedEntryFiles()) {
        const encrypted = JSON.parse(fs.readFileSync(filePath, "utf8")) as EncryptedEntryFile;
        const plaintext = decryptUtf8(encrypted, oldKey, `entry:${encrypted.id}`);
        decryptedEntries.push(JSON.parse(plaintext) as KnowledgeEntry);
      }
    } finally {
      oldKey.fill(0);
    }

    const newSalt = crypto.randomBytes(32).toString("hex");
    const newKey = deriveKey(newPassword, newSalt, SCRYPT_PARAMS);
    const newVerifier = encryptUtf8(VERIFIER_PLAINTEXT, newKey, VERIFIER_AAD);
    const now = new Date().toISOString();

    for (const entry of decryptedEntries) {
      this.writeEncryptedEntry(entry, newKey);
    }

    this.writeVault({
      version: 1,
      kdf: "scrypt",
      kdfParams: { ...SCRYPT_PARAMS },
      salt: newSalt,
      verifier: newVerifier,
      createdAt: vault.createdAt,
      updatedAt: now,
    });

    if (wasUnlocked) {
      this.lock();
      this.key = newKey;
      this.memDb = new DatabaseSync(":memory:");
      this.memDb.exec(MEMORY_SCHEMA_SQL);
      for (const entry of decryptedEntries) {
        this.indexInMemory(this.memDb, entry);
      }
      this.unlockedAt = now;
      this.scheduleAutoLock();
    } else {
      newKey.fill(0);
    }

    return this.getStatus();
  }

  async search(query: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchResult[]> {
    const { db } = this.requireUnlocked();
    const limit = query.limit ?? 20;
    const matchExpr = buildFtsMatchQuery(query.text);
    const requiredTags = (query.tags ?? []).map((t) => t.toLowerCase());

    let results: KnowledgeSearchResult[];

    if (matchExpr) {
      const sql = query.scope
        ? `SELECT e.*, bm25(secret_kb_fts) AS score,
                  snippet(secret_kb_fts, 5, '[', ']', '...', 16) AS snippet
           FROM secret_kb_fts
           JOIN secret_kb_entries e ON e.id = secret_kb_fts.id
           WHERE secret_kb_fts MATCH ? AND e.scope = ?
           ORDER BY score ASC
           LIMIT ?`
        : `SELECT e.*, bm25(secret_kb_fts) AS score,
                  snippet(secret_kb_fts, 5, '[', ']', '...', 16) AS snippet
           FROM secret_kb_fts
           JOIN secret_kb_entries e ON e.id = secret_kb_fts.id
           WHERE secret_kb_fts MATCH ?
           ORDER BY score ASC
           LIMIT ?`;

      const rows = (
        query.scope
          ? db.prepare(sql).all(matchExpr, query.scope, limit * 3)
          : db.prepare(sql).all(matchExpr, limit * 3)
      ) as unknown as SecretKbSearchRow[];

      results = rows.map((row) => ({
        entry: rowToEntry(row),
        score: -row.score,
        ...(row.snippet ? { snippet: row.snippet } : {}),
      }));
    } else {
      const sql = query.scope
        ? `SELECT * FROM secret_kb_entries WHERE scope = ? ORDER BY updated_at DESC LIMIT ?`
        : `SELECT * FROM secret_kb_entries ORDER BY updated_at DESC LIMIT ?`;

      const rows = (
        query.scope ? db.prepare(sql).all(query.scope, limit * 3) : db.prepare(sql).all(limit * 3)
      ) as unknown as SecretKbRow[];

      results = rows.map((row) => ({
        entry: rowToEntry(row),
        score: 0,
      }));
    }

    if (requiredTags.length > 0) {
      results = results.filter((r) => {
        const entryTags = new Set(r.entry.tags.map((t) => t.toLowerCase()));
        return requiredTags.every((tag) => entryTags.has(tag));
      });
    }

    return results.slice(0, limit);
  }

  async listAll(): Promise<readonly KnowledgeEntry[]> {
    const { db } = this.requireUnlocked();
    const rows = db
      .prepare("SELECT * FROM secret_kb_entries ORDER BY updated_at DESC")
      .all() as unknown as SecretKbRow[];
    return rows.map(rowToEntry);
  }

  async getById(id: string): Promise<KnowledgeEntry | undefined> {
    const { db } = this.requireUnlocked();
    const row = db
      .prepare("SELECT * FROM secret_kb_entries WHERE id = ?")
      .get(id) as SecretKbRow | undefined;
    return row ? rowToEntry(row) : undefined;
  }

  async upsert(input: KnowledgeUpsertInput): Promise<KnowledgeEntry> {
    const { key, db } = this.requireUnlocked();
    const now = new Date().toISOString();
    const id = input.id ? slugifyId(input.id) : slugifyId(input.title);
    const existing = await this.getById(id);

    const entry: KnowledgeEntry = {
      id,
      title: input.title,
      ...(input.summary !== undefined
        ? { summary: input.summary }
        : existing?.summary !== undefined
          ? { summary: existing.summary }
          : {}),
      scope: input.scope ?? existing?.scope ?? "global",
      content: input.content,
      tags: input.tags ?? existing?.tags ?? [],
      ...(input.sourceAgent !== undefined
        ? { sourceAgent: input.sourceAgent }
        : existing?.sourceAgent !== undefined
          ? { sourceAgent: existing.sourceAgent }
          : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.writeEncryptedEntry(entry, key);
    this.indexInMemory(db, entry);
    return entry;
  }

  async remove(id: string): Promise<boolean> {
    const { db } = this.requireUnlocked();
    const existing = await this.getById(id);
    const filePath = this.entryFilePath(id);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    db.prepare("DELETE FROM secret_kb_fts WHERE id = ?").run(id);
    const res = db.prepare("DELETE FROM secret_kb_entries WHERE id = ?").run(id);
    return Boolean(existing || res.changes > 0);
  }
}
