// Archives and restores Paseo workspaces. Restoring has no CLI command, so it goes
// through Paseo's own client library, the one the `paseo` CLI ships; archiving and
// reading an agent's status use the CLI. Everything goes through a runner, so tests
// pass a fake one and never touch the daemon.

import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { paseoPluginRoot } from "./install-state.mjs";

export type Recovery = { kind: string; action?: string; reason?: string; message?: string };

export interface ControlRunner {
  inspect(workspaceId: string): Promise<Recovery>;
  restore(workspaceId: string): Promise<void>;
  archive(workspaceId: string): Promise<void>;
  /** The agent's status as Paseo reports it ("idle", "running", ...), or null when unknown. */
  agentStatus(agentId: string): Promise<string | null>;
}

/** Restores the workspace only when Paseo says it can be recovered. Returns what happened, in a few words. */
export async function restoreWorkspace(workspaceId: string, runner: ControlRunner): Promise<string> {
  const state = await runner.inspect(workspaceId);
  if (state.kind !== "recoverable") return `not restored: ${state.reason ?? state.message ?? state.kind}`;
  await runner.restore(workspaceId);
  return "restored";
}

export async function archiveWorkspace(workspaceId: string, runner: ControlRunner): Promise<void> {
  await runner.archive(workspaceId);
}

function onPath(name: string, env: Record<string, string | undefined>): string | null {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** npm's global package folder (`npm root -g`), or null when npm is missing or fails. */
function npmGlobalRoot(env: Record<string, string | undefined>): string | null {
  try {
    const out = execFileSync("npm", ["root", "-g"], { encoding: "utf8", env: env as NodeJS.ProcessEnv, timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/**
 * The installed @getpaseo/cli package folder, used for restoring workspaces:
 *   1. $PASEO_CLI_ROOT when set;
 *   2. found from the `paseo` command on PATH (the folder above it whose package.json is @getpaseo/cli);
 *   3. `$(npm root -g)/@getpaseo/cli`, where `npm install -g @getpaseo/cli` puts it.
 */
export function paseoCliRoot(env: Record<string, string | undefined> = process.env, npmRoot: (env: Record<string, string | undefined>) => string | null = npmGlobalRoot): string {
  if (env.PASEO_CLI_ROOT) return env.PASEO_CLI_ROOT;
  const bin = onPath("paseo", env);
  if (bin) {
    let dir = dirname(realpathSync(bin));
    for (let i = 0; i < 6; i++) {
      try {
        if (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === "@getpaseo/cli") return dir;
      } catch {
        // not here
      }
      dir = dirname(dir);
    }
  }
  const root = npmRoot(env);
  if (root) return join(root, "@getpaseo", "cli");
  throw new Error("Paseo's CLI was not found: put `paseo` on PATH, or set PASEO_CLI_ROOT to the @getpaseo/cli folder");
}

type Client = {
  connect(): Promise<void>;
  inspectWorkspaceRecovery(id: string): Promise<Recovery>;
  restoreWorkspace(id: string): Promise<void>;
  close(): Promise<void>;
};

function readTrimmed(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Where `@getpaseo/client` lives: inside the CLI package, else the folder beside it. */
function clientPackage(root: string): string {
  for (const dir of [join(root, "node_modules", "@getpaseo", "client"), join(root, "..", "client")]) {
    if (existsSync(join(dir, "dist", "daemon-client.js"))) return dir;
  }
  throw new Error(`Paseo's client package (@getpaseo/client) was not found under ${root}: set PASEO_CLI_ROOT to the @getpaseo/cli folder`);
}

/** The daemon's websocket address from <paseoHome>/config.json (`daemon.listen`), default 127.0.0.1:6767. */
function daemonUrl(paseoHome: string): string {
  let listen = "127.0.0.1:6767";
  try {
    const l = JSON.parse(readFileSync(join(paseoHome, "config.json"), "utf8"))?.daemon?.listen;
    if (typeof l === "string" && l) listen = l;
  } catch {
    // default
  }
  if (listen.startsWith("0.0.0.0:")) listen = `127.0.0.1:${listen.slice("0.0.0.0:".length)}`;
  return `ws://${listen}/ws`;
}

async function withClient<T>(env: Record<string, string | undefined>, work: (client: Client) => Promise<T>): Promise<T> {
  const root = paseoCliRoot(env);
  const { DaemonClient } = await import(pathToFileURL(join(clientPackage(root), "dist", "daemon-client.js")).href);
  const home = env.PASEO_HOME || join(env.HOME || homedir(), ".paseo");
  const credentialFile = join(home, "local-credential");
  const client: Client = new DaemonClient({
    url: daemonUrl(home),
    clientId: readTrimmed(join(home, "cli-client-id")) ?? randomUUID(),
    clientType: "cli",
    localCredential: () => readTrimmed(credentialFile),
  });
  try {
    await client.connect();
    return await work(client);
  } finally {
    await client.close().catch(() => {});
  }
}

/** The real runner: the client library for restore, the `paseo` CLI for the rest. */
export function paseoRunner(env: Record<string, string | undefined> = process.env): ControlRunner {
  // Asynchronous, so the daemon's sweep never blocks its event loop while the CLI runs.
  const run = promisify(execFile);
  const paseo = async (args: string[]) => (await run("paseo", args, { encoding: "utf8", env: env as NodeJS.ProcessEnv, timeout: 30_000 })).stdout;
  return {
    inspect: (id) => withClient(env, (c) => c.inspectWorkspaceRecovery(id)),
    restore: (id) => withClient(env, (c) => c.restoreWorkspace(id)),
    archive: async (id) => {
      await paseo(["workspace", "archive", id]);
    },
    agentStatus: async (id) => {
      const raw = JSON.parse(await paseo(["agent", "inspect", id, "--json"]));
      const status = raw?.Status ?? raw?.status;
      return typeof status === "string" ? status.toLowerCase() : null;
    },
  };
}

// The daemon loads the server half as a bundle, where import.meta.url is undefined, so
// the path is worked out when needed and falls back to the folder Paseo's config.json
// says the plugin is installed in.
export function controlCli(env: Record<string, string | undefined> = process.env, here: string | null | undefined = import.meta.url): string {
  try {
    if (typeof here === "string") return join(dirname(fileURLToPath(here)), "..", "tools", "workspace-control.ts");
  } catch {
    // fall through
  }
  const root = paseoPluginRoot(env);
  if (!root) throw new Error("paseo-tabs: Paseo's config.json names no folder for this plugin; set PASEO_TABS_CONTROL");
  return join(root, "tools", "workspace-control.ts");
}

/** The command that runs tools/workspace-control.ts, or $PASEO_TABS_CONTROL (a JSON array) when set. */
export function controlCommand(env: Record<string, string | undefined> = process.env): string[] {
  if (env.PASEO_TABS_CONTROL) {
    const parsed = JSON.parse(env.PASEO_TABS_CONTROL);
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((p) => typeof p === "string")) return parsed;
  }
  return [process.execPath, controlCli(env)];
}

/** Runs `workspace-control restore <id>` and waits at most timeoutMs. Never throws; returns its one-line report. */
export function runRestore(workspaceId: string, env: Record<string, string | undefined> = process.env, timeoutMs = 20_000): string {
  try {
    const [cmd, ...args] = controlCommand(env);
    const r = spawnSync(cmd, [...args, "restore", workspaceId], { encoding: "utf8", env: env as NodeJS.ProcessEnv, timeout: timeoutMs });
    return (r.stdout || r.stderr || "").trim() || `restore exited ${r.status}`;
  } catch (error) {
    return `restore failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Starts `workspace-control restore <id>` in the background, for callers that must not wait. */
export function startRestore(workspaceId: string, env: Record<string, string | undefined> = process.env): void {
  try {
    const [cmd, ...args] = controlCommand(env);
    spawn(cmd, [...args, "restore", workspaceId], { detached: true, stdio: "ignore", env: env as NodeJS.ProcessEnv }).unref();
  } catch {
    // best effort
  }
}
