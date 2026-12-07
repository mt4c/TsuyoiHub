import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { buildWindowsTrayScript } from "./windows.js";

export type TrayAction = "ready" | "open_ui" | "open_settings" | "quit";

export interface SystemTrayOptions {
  /** Initial Web UI URL opened on left-click or "Open Web UI". */
  readonly url: string;
  /** Optional custom handler invoked when the user triggers Open Web UI / Settings. */
  readonly onOpenUrl?: (url: string) => void;
  /** Optional handler invoked when the user clicks "Stop TsuyoiHub" in the tray menu. */
  readonly onQuit?: () => void;
  /** Override platform for testing. Defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform;
}

export interface TrayController {
  readonly supported: boolean;
  readonly active: boolean;
  start(): Promise<void>;
  updateUrl(url: string): void;
  stop(): Promise<void>;
}

/**
 * Opens a local URL in the user's default browser without blocking the event loop.
 */
export function openUrlInBrowser(url: string, platform: NodeJS.Platform = process.platform): void {
  if (platform === "win32") {
    const child = spawn("cmd.exe", ["/c", "start", "", url], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
    return;
  }
  if (platform === "darwin") {
    const child = spawn("open", [url], { detached: true, stdio: "ignore" });
    child.unref();
    return;
  }
  const child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
  child.unref();
}

export function formatTrayTooltip(url: string): string {
  try {
    const parsed = new URL(url);
    return `TsuyoiHub (${parsed.host})`.slice(0, 63);
  } catch {
    return "TsuyoiHub";
  }
}

export function parseTrayActionLine(line: string): TrayAction | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(trimmed) as { action?: unknown };
    if (
      parsed.action === "ready" ||
      parsed.action === "open_ui" ||
      parsed.action === "open_settings" ||
      parsed.action === "quit"
    ) {
      return parsed.action;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export class SystemTrayController implements TrayController {
  private currentUrl: string;
  private readonly onOpenUrl: (url: string) => void;
  private readonly onQuit: (() => void) | undefined;
  private readonly platform: NodeJS.Platform;
  private child: ChildProcess | undefined;
  private stopping = false;

  constructor(options: SystemTrayOptions) {
    this.currentUrl = options.url;
    this.platform = options.platform ?? process.platform;
    this.onOpenUrl = options.onOpenUrl ?? ((url) => openUrlInBrowser(url, this.platform));
    this.onQuit = options.onQuit;
  }

  get supported(): boolean {
    return this.platform === "win32";
  }

  get active(): boolean {
    return this.child !== undefined && !this.child.killed;
  }

  handleAction(action: TrayAction): void {
    if (action === "open_ui") {
      this.onOpenUrl(this.currentUrl);
    } else if (action === "open_settings") {
      const settingsUrl = this.currentUrl.endsWith("/")
        ? `${this.currentUrl}#settings`
        : `${this.currentUrl}/#settings`;
      this.onOpenUrl(settingsUrl);
    } else if (action === "quit") {
      this.onQuit?.();
    }
  }

  async start(): Promise<void> {
    if (!this.supported || this.child) {
      return;
    }
    this.stopping = false;
    const script = buildWindowsTrayScript(formatTrayTooltip(this.currentUrl));
    const encoded = Buffer.from(script, "utf16le").toString("base64");

    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    this.child = child;

    if (child.stdout) {
      const rl = readline.createInterface({ input: child.stdout });
      rl.on("line", (line) => {
        const action = parseTrayActionLine(line);
        if (action) {
          this.handleAction(action);
        }
      });
    }

    child.once("exit", () => {
      if (this.child === child) {
        this.child = undefined;
      }
    });
  }

  updateUrl(url: string): void {
    this.currentUrl = url;
    if (this.child?.stdin?.writable) {
      this.child.stdin.write(`UPDATE_TOOLTIP ${formatTrayTooltip(url)}\n`);
    }
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child || this.stopping) {
      return;
    }
    this.stopping = true;
    this.child = undefined;

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // Ignore already exited child.
        }
        resolve();
      }, 1500);

      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });

      try {
        if (child.stdin?.writable) {
          child.stdin.write("QUIT\n");
          child.stdin.end();
        } else {
          child.kill();
        }
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}

export function createSystemTray(options: SystemTrayOptions): TrayController {
  return new SystemTrayController(options);
}

export { buildWindowsTrayScript } from "./windows.js";
