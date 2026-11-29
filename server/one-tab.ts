// One chat tab per workspace: refuses to create a second top-level agent in a workspace that
// already has a live one. A second tab makes the Pending panel lose track of which tab is in front.
//
// Never blocks on a bug: any error inside the guard lets the creation go through.

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { loadState } from "./paseo-state.ts";

export const REFUSAL = "This workspace already has a chat tab. Start a fresh workspace with a single tab for a new task.";
export const ALLOW_KEY = "tabs/allow-extra-tab";
const PARENT_LABEL = "paseo.parent-agent-id";

type Json = unknown;
type Rec = Record<string, Json>;

export interface CreateRequest {
  workspaceId?: string | null;
  metadata?: Rec;
  labels?: Rec;
  background?: boolean;
  parentAgentId?: string | null;
  config?: Rec & { labels?: Rec; metadata?: Rec; parentAgentId?: string | null };
}

const nonEmpty = (v: Json) => typeof v === "string" && v !== "";
const isTrue = (v: Json) => v === true || v === "true";

/** True when the request starts a subagent: any place Paseo may carry its parent. */
export function hasParent(request: CreateRequest): boolean {
  return (
    nonEmpty(request.parentAgentId) ||
    nonEmpty(request.labels?.[PARENT_LABEL]) ||
    nonEmpty(request.config?.parentAgentId) ||
    nonEmpty(request.config?.labels?.[PARENT_LABEL]) ||
    nonEmpty(request.metadata?.[PARENT_LABEL]) ||
    nonEmpty(request.metadata?.parentAgentId)
  );
}

function allowedExplicitly(request: CreateRequest): boolean {
  return (
    isTrue(request.metadata?.[ALLOW_KEY]) ||
    isTrue(request.labels?.[ALLOW_KEY]) ||
    isTrue(request.config?.labels?.[ALLOW_KEY]) ||
    isTrue(request.config?.metadata?.[ALLOW_KEY])
  );
}

export interface Inspection {
  workspaceId: string | null;
  liveTabs: number;
  parent: boolean;
  background: boolean;
  escape: boolean;
  /** "refuse" or the reason the creation is allowed. */
  decision: string;
}

/** What the guard makes of a request. Throws only on bugs. */
export function inspect(request: CreateRequest, home: string): Inspection {
  const workspaceId = nonEmpty(request.workspaceId) ? (request.workspaceId as string) : null;
  const parent = hasParent(request);
  const background = request.background === true;
  const escape = allowedExplicitly(request);
  const out = { workspaceId, liveTabs: 0, parent, background, escape, decision: "" };
  if (!workspaceId) return { ...out, decision: "allow: no workspace" };
  const state = loadState(home);
  const workspace = state.workspaces.find((w) => w.id === workspaceId);
  if (!workspace || workspace.archivedAt) return { ...out, decision: "allow: unknown workspace" };
  out.liveTabs = state.agents.filter(
    (a) => a.workspaceId === workspaceId && a.archivedAt === null && a.status !== "closed" && a.parentAgentId === null,
  ).length;
  if (background) return { ...out, decision: "allow: background" };
  if (parent) return { ...out, decision: "allow: parent" };
  if (escape) return { ...out, decision: "allow: escape label" };
  if (out.liveTabs === 0) return { ...out, decision: "allow: first tab" };
  return { ...out, decision: "refuse" };
}

/** The refusal message when this creation should be refused, else null. */
export function check(request: CreateRequest, home: string): string | null {
  return inspect(request, home).decision === "refuse" ? REFUSAL : null;
}

const keys = (o: unknown) => (o && typeof o === "object" ? Object.keys(o).sort() : []);
const seen = (o: unknown) => (o && typeof o === "object" ? o : null);

function logLine(request: CreateRequest, i: Inspection, mode: string, dry: boolean): string {
  return JSON.stringify({
    at: new Date().toISOString(),
    mode: dry ? `${mode} (dry run)` : mode,
    workspaceId: i.workspaceId,
    liveTabs: i.liveTabs,
    requestKeys: keys(request),
    configKeys: keys(request.config),
    labels: seen(request.labels) ?? seen(request.config?.labels),
    metadata: seen(request.metadata),
    parentDetected: i.parent,
    background: i.background,
    decision: i.decision === "refuse" ? (mode === "on" && !dry ? "refuse" : "would refuse") : i.decision,
  });
}

export function oneTabHook(o: { mode: () => "off" | "log" | "on"; home: string; logFile: string; dryRun: () => boolean }) {
  return async ({ request: raw }: { request: object }): Promise<undefined> => {
    const request = raw as CreateRequest;
    let refuse = false;
    try {
      const mode = o.mode();
      if (mode === "off") return undefined;
      const i = inspect(request, o.home);
      const dry = o.dryRun();
      if (i.liveTabs > 0 || i.decision === "refuse") {
        try {
          mkdirSync(dirname(o.logFile), { recursive: true });
          appendFileSync(o.logFile, logLine(request, i, mode, dry) + "\n");
        } catch (error) {
          console.error("paseo-tabs one-tab: could not write the log:", error);
        }
      }
      refuse = i.decision === "refuse" && mode === "on" && !dry;
    } catch (error) {
      console.error("paseo-tabs one-tab: guard error, allowing the creation:", error);
      return undefined;
    }
    if (refuse) throw new Error(REFUSAL);
    return undefined;
  };
}
