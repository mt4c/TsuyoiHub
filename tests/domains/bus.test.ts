import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHubPaths } from "../../src/config/index.js";
import { TsuyoiHubRuntime } from "../../src/runtime.js";

const tempDirs: string[] = [];

function createTempHub(): TsuyoiHubRuntime {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsuyoi-bus-"));
  tempDirs.push(dir);
  const paths = resolveHubPaths({ env: { TSUYOIHUB_HOME: dir } });
  return new TsuyoiHubRuntime({ paths });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Agent Service Bus", () => {
  it("registers agents, delivers direct/topic messages, and supports long-poll wait", async () => {
    const runtime = createTempHub();
    await runtime.open();
    try {
      await runtime.bus.registerAgent({
        agentId: "agent-a",
        name: "Planner",
        role: "architect",
        repo: "TsuyoiHub",
        capabilities: ["plan"],
      });
      await runtime.bus.registerAgent({
        agentId: "agent-b",
        name: "Builder",
        role: "coder",
        capabilities: ["typescript"],
      });

      const agents = await runtime.bus.listAgents();
      expect(agents.length).toBe(2);
      expect(await runtime.bus.heartbeat("agent-b")).toBe(true);

      // Start waiting before the message arrives.
      const waitPromise = runtime.bus.waitForMessages({
        agentId: "agent-b",
        topic: "handoff",
        timeoutMs: 2_000,
        autoAck: true,
      });

      setTimeout(() => {
        void runtime.bus.publish({
          topic: "handoff",
          senderId: "agent-a",
          recipientId: "agent-b",
          payload: { step: "implement-bus" },
        });
      }, 40);

      const received = await waitPromise;
      expect(received.length).toBe(1);
      expect(received[0]?.payload).toEqual({ step: "implement-bus" });

      // Already auto-acked, so subsequent poll is empty.
      const afterAck = await runtime.bus.consume({ agentId: "agent-b", topic: "handoff" });
      expect(afterAck).toEqual([]);
    } finally {
      await runtime.close();
    }
  });

  it("supports shared task creation, atomic claiming, and completion with KB refs", async () => {
    const runtime = createTempHub();
    await runtime.open();
    try {
      const task = await runtime.bus.createTask({
        title: "Add FTS5 tests",
        description: "Cover BM25 ranking",
        createdBy: "agent-a",
        requiredCapabilities: ["typescript"],
        kbRefs: ["sqlite-wal"],
      });
      expect(task.status).toBe("open");

      const claimed = await runtime.bus.claimTask(task.id, "agent-b");
      expect(claimed?.status).toBe("claimed");
      expect(claimed?.claimedBy).toBe("agent-b");

      // Second agent cannot double-claim.
      const doubleClaim = await runtime.bus.claimTask(task.id, "agent-c");
      expect(doubleClaim).toBeUndefined();

      const completed = await runtime.bus.completeTask({
        taskId: task.id,
        agentId: "agent-b",
        resultSummary: "Added tests and verified pass",
        kbRefs: ["fts5-sanitization"],
      });
      expect(completed?.status).toBe("completed");
      expect(completed?.resultSummary).toBe("Added tests and verified pass");
      expect(completed?.kbRefs).toEqual(["sqlite-wal", "fts5-sanitization"]);
    } finally {
      await runtime.close();
    }
  });
});
