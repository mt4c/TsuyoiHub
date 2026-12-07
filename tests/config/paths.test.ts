import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HUB_DIRNAME,
  HUB_HOME_ENV_VAR,
  resolveHubPaths,
} from "../../src/config/index.js";

describe("resolveHubPaths", () => {
  it("resolves default paths under the user home directory", () => {
    const homeDir = path.resolve("tmp-home");
    const paths = resolveHubPaths({ env: {}, homeDir });
    const expectedRoot = path.join(homeDir, DEFAULT_HUB_DIRNAME);

    expect(paths.root).toBe(expectedRoot);
    expect(paths.memoryDir).toBe(path.join(expectedRoot, "memory"));
    expect(paths.kbDir).toBe(path.join(expectedRoot, "kb"));
    expect(paths.dbPath).toBe(path.join(expectedRoot, "state.db"));
    expect(paths.configPath).toBe(path.join(expectedRoot, "config.yaml"));
    expect(paths.localConfigPath).toBe(path.join(expectedRoot, "local.yaml"));
    expect(paths.runtimeDir).toBe(path.join(expectedRoot, "run"));
  });

  it("uses TSUYOIHUB_HOME when set", () => {
    const customRoot = path.resolve("custom-tsuyoihub-home");
    const paths = resolveHubPaths({
      env: { [HUB_HOME_ENV_VAR]: customRoot },
      homeDir: path.resolve("ignored-home"),
    });

    expect(paths.root).toBe(customRoot);
    expect(paths.memoryDir).toBe(path.join(customRoot, "memory"));
    expect(paths.kbDir).toBe(path.join(customRoot, "kb"));
    expect(paths.dbPath).toBe(path.join(customRoot, "state.db"));
  });

  it("ignores blank TSUYOIHUB_HOME values", () => {
    const homeDir = path.resolve("fallback-home");
    const paths = resolveHubPaths({
      env: { [HUB_HOME_ENV_VAR]: "   " },
      homeDir,
    });

    expect(paths.root).toBe(path.join(homeDir, DEFAULT_HUB_DIRNAME));
  });
});
