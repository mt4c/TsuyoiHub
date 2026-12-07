import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/paths.js";
import {
  EncryptedSecretKnowledgeBaseStore,
  SecretKbAuthError,
  SecretKbLockedError,
} from "../../src/domains/secret-kb/index.js";
import { exportHub, importHub, initHub } from "../../src/storage/portable.js";

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe("EncryptedSecretKnowledgeBaseStore", () => {
  it("encrypts entries at rest, searches in-memory FTS5 when unlocked, and blocks access when locked", async () => {
    const dir = makeTempDir("tsuyoi-secret-kb-");
    try {
      const store = new EncryptedSecretKnowledgeBaseStore(dir);
      expect(store.getStatus().initialized).toBe(false);
      expect(store.getStatus().unlocked).toBe(false);

      await expect(store.search({ text: "token" })).rejects.toBeInstanceOf(SecretKbLockedError);

      const status = await store.initialize("correct-horse-battery", { autoLockMinutes: 10 });
      expect(status.initialized).toBe(true);
      expect(status.unlocked).toBe(true);

      const saved = await store.upsert({
        id: "prod-api-key",
        title: "Production API Key",
        summary: "Gateway credentials",
        scope: "repo:payments",
        tags: ["prod", "credentials"],
        content: "SUPER_SECRET_VALUE_987654321",
      });
      expect(saved.id).toBe("prod-api-key");

      // Verify disk file is encrypted and contains zero plaintext
      const encRaw = fs.readFileSync(path.join(dir, "prod-api-key.enc.json"), "utf8");
      expect(encRaw).not.toContain("SUPER_SECRET_VALUE_987654321");
      expect(encRaw).not.toContain("Production API Key");

      // In-memory FTS5 search works while unlocked
      const hits = await store.search({ text: "SUPER_SECRET_VALUE", scope: "repo:payments", tags: ["prod"] });
      expect(hits).toHaveLength(1);
      expect(hits[0]?.entry.content).toBe("SUPER_SECRET_VALUE_987654321");

      // Lock zeroes memory and blocks access
      const lockedStatus = store.lock();
      expect(lockedStatus.unlocked).toBe(false);
      expect(lockedStatus.entryCount).toBe(1);
      await expect(store.listAll()).rejects.toBeInstanceOf(SecretKbLockedError);

      // Wrong password rejected
      await expect(store.unlock("wrong-password")).rejects.toBeInstanceOf(SecretKbAuthError);

      // Correct password unlocks and restores FTS5 index
      await store.unlock("correct-horse-battery");
      const afterUnlock = await store.getById("prod-api-key");
      expect(afterUnlock?.content).toBe("SUPER_SECRET_VALUE_987654321");

      // Change password re-encrypts vault & entries
      await store.changePassword("correct-horse-battery", "new-master-passphrase");
      store.lock();
      await expect(store.unlock("correct-horse-battery")).rejects.toBeInstanceOf(SecretKbAuthError);
      await store.unlock("new-master-passphrase");
      const afterChpw = await store.getById("prod-api-key");
      expect(afterChpw?.content).toBe("SUPER_SECRET_VALUE_987654321");

      // Delete removes entry
      expect(await store.remove("prod-api-key")).toBe(true);
      expect(store.getStatus().entryCount).toBe(0);
      store.lock();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports and imports encrypted Secret KB cleanly across hubs without leaking plaintext", async () => {
    const srcHome = makeTempDir("tsuyoi-secret-src-");
    const exportDir = makeTempDir("tsuyoi-secret-exp-");
    const destHome = makeTempDir("tsuyoi-secret-dst-");
    try {
      const srcPaths = resolveHubPaths({ env: { TSUYOIHUB_HOME: srcHome } });
      initHub({ paths: srcPaths });
      const srcStore = new EncryptedSecretKnowledgeBaseStore(srcPaths.secretKbDir);
      await srcStore.initialize("portable-secret-pw");
      await srcStore.upsert({
        id: "ssh-note",
        title: "Bastion SSH Note",
        content: "ssh -i ~/.ssh/bastion.pem admin@10.0.0.42",
      });
      srcStore.lock();

      exportHub({ paths: srcPaths, destination: exportDir, force: true });
      const destPaths = resolveHubPaths({ env: { TSUYOIHUB_HOME: destHome } });
      importHub({ source: exportDir, paths: destPaths });

      const destStore = new EncryptedSecretKnowledgeBaseStore(destPaths.secretKbDir);
      expect(destStore.getStatus().initialized).toBe(true);
      expect(destStore.getStatus().entryCount).toBe(1);
      await destStore.unlock("portable-secret-pw");
      const imported = await destStore.getById("ssh-note");
      expect(imported?.content).toContain("bastion.pem");
      destStore.lock();
    } finally {
      fs.rmSync(srcHome, { recursive: true, force: true });
      fs.rmSync(exportDir, { recursive: true, force: true });
      fs.rmSync(destHome, { recursive: true, force: true });
    }
  });
});
