import fs from "node:fs";
import path from "node:path";

export const LINK_AGENT_MARKER_START = "<!-- tsuyoihub:bootstrap -->";
export const LINK_AGENT_MARKER_END = "<!-- /tsuyoihub:bootstrap -->";

export const LINK_AGENT_POINTER_LINE =
  "At session start, load shared rules and patterns from TsuyoiHub via MCP `memory_bootstrap` (or run `tsuyoi memory init`).";

export const LINK_AGENT_PRESETS: Readonly<Record<string, string>> = {
  agents: "AGENTS.md",
  claude: "CLAUDE.md",
  copilot: path.join(".github", "copilot-instructions.md"),
};

export interface LinkAgentOptions {
  readonly target?: string;
  readonly cwd?: string;
}

export interface LinkAgentResult {
  readonly filePath: string;
  readonly action: "created" | "updated" | "unchanged";
}

function buildPointerBlock(): string {
  return `${LINK_AGENT_MARKER_START}\n${LINK_AGENT_POINTER_LINE}\n${LINK_AGENT_MARKER_END}`;
}

/**
 * Idempotently writes or updates a one-line TsuyoiHub bootstrap pointer in an agent instruction file
 * (such as AGENTS.md, CLAUDE.md, or .github/copilot-instructions.md).
 */
export function linkAgentFile(options: LinkAgentOptions = {}): LinkAgentResult {
  const cwd = options.cwd ?? process.cwd();
  const rawTarget = options.target?.trim() || "agents";
  const presetPath = LINK_AGENT_PRESETS[rawTarget.toLowerCase()];
  const filePath = path.resolve(cwd, presetPath ?? rawTarget);
  const block = buildPointerBlock();

  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${block}\n`, "utf8");
    return { filePath, action: "created" };
  }

  const existing = fs.readFileSync(filePath, "utf8");
  const startIdx = existing.indexOf(LINK_AGENT_MARKER_START);
  const endIdx = existing.indexOf(LINK_AGENT_MARKER_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const currentBlock = existing.slice(startIdx, endIdx + LINK_AGENT_MARKER_END.length);
    if (currentBlock === block) {
      return { filePath, action: "unchanged" };
    }
    const updated =
      existing.slice(0, startIdx) +
      block +
      existing.slice(endIdx + LINK_AGENT_MARKER_END.length);
    fs.writeFileSync(filePath, updated, "utf8");
    return { filePath, action: "updated" };
  }

  const separator = existing.endsWith("\n") ? "\n" : "\n\n";
  fs.writeFileSync(filePath, `${existing}${separator}${block}\n`, "utf8");
  return { filePath, action: "updated" };
}
