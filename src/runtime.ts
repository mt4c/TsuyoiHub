import { loadEffectiveConfig, resolveHubPaths, type EffectiveHubConfig, type HubPaths } from "./config/index.js";
import { SqliteAgentServiceBus } from "./domains/bus/index.js";
import { SqliteKnowledgeBaseStore } from "./domains/kb/index.js";
import { FileMemoryStore } from "./domains/memory/index.js";
import { EncryptedSecretKnowledgeBaseStore } from "./domains/secret-kb/index.js";
import { ObservabilityManager } from "./observability/index.js";
import { initHub } from "./storage/portable.js";
import { TsuyoiSqliteStore } from "./storage/sqlite.js";

export interface TsuyoiHubRuntimeOptions {
  readonly paths?: HubPaths;
  readonly dbPathOverride?: string;
}

/**
 * Unified local runtime owning storage, common init memory, knowledge base,
 * encrypted secret knowledge base, agent service bus, and rotating observability.
 */
export class TsuyoiHubRuntime {
  readonly paths: HubPaths;
  config: EffectiveHubConfig;
  readonly sqlite: TsuyoiSqliteStore;
  readonly memory: FileMemoryStore;
  readonly kb: SqliteKnowledgeBaseStore;
  readonly secretKb: EncryptedSecretKnowledgeBaseStore;
  readonly bus: SqliteAgentServiceBus;
  readonly observability: ObservabilityManager;

  private opened = false;

  constructor(options: TsuyoiHubRuntimeOptions = {}) {
    this.paths = options.paths ?? resolveHubPaths();
    initHub({ paths: this.paths });
    this.config = loadEffectiveConfig(this.paths);
    this.sqlite = new TsuyoiSqliteStore(options.dbPathOverride ?? this.paths.dbPath);
    this.memory = new FileMemoryStore(this.paths.memoryDir);
    this.kb = new SqliteKnowledgeBaseStore(this.paths.kbDir, this.sqlite);
    this.secretKb = new EncryptedSecretKnowledgeBaseStore(this.paths.secretKbDir);
    this.bus = new SqliteAgentServiceBus(this.sqlite);
    this.observability = new ObservabilityManager({
      logsDir: this.paths.logsDir,
      metricsDir: this.paths.metricsDir,
    });
  }

  reloadConfig(): EffectiveHubConfig {
    this.config = loadEffectiveConfig(this.paths);
    return this.config;
  }

  async open(): Promise<void> {
    if (this.opened) {
      return;
    }
    await this.sqlite.open();
    await this.kb.reindex();
    this.observability.start();
    this.opened = true;
  }

  async close(): Promise<void> {
    if (!this.opened) {
      return;
    }
    this.secretKb.lock();
    this.observability.stop();
    await this.sqlite.close();
    this.opened = false;
  }
}
