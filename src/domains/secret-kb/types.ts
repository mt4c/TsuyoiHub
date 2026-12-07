import type {
  KnowledgeEntry,
  KnowledgeSearchQuery,
  KnowledgeSearchResult,
  KnowledgeUpsertInput,
} from "../kb/types.js";

export interface SecretKbStatus {
  readonly initialized: boolean;
  readonly unlocked: boolean;
  readonly entryCount: number;
  readonly autoLockMinutes: number;
  readonly unlockedAt?: string;
  readonly expiresAt?: string;
}

export interface SecretKbUnlockOptions {
  /** Idle auto-lock timeout in minutes (0 disables auto-lock; default: 15). */
  readonly autoLockMinutes?: number;
}

export class SecretKbLockedError extends Error {
  constructor(message = "Secret KB is locked. Unlock it with your password first.") {
    super(message);
    this.name = "SecretKbLockedError";
  }
}

export class SecretKbAuthError extends Error {
  constructor(message = "Invalid Secret KB password.") {
    super(message);
    this.name = "SecretKbAuthError";
  }
}

export interface SecretKnowledgeBaseStore {
  getStatus(): SecretKbStatus;
  initialize(password: string, options?: SecretKbUnlockOptions): Promise<SecretKbStatus>;
  unlock(password: string, options?: SecretKbUnlockOptions): Promise<SecretKbStatus>;
  lock(): SecretKbStatus;
  changePassword(currentPassword: string, newPassword: string): Promise<SecretKbStatus>;
  search(query: KnowledgeSearchQuery): Promise<readonly KnowledgeSearchResult[]>;
  listAll(): Promise<readonly KnowledgeEntry[]>;
  getById(id: string): Promise<KnowledgeEntry | undefined>;
  upsert(input: KnowledgeUpsertInput): Promise<KnowledgeEntry>;
  remove(id: string): Promise<boolean>;
}
