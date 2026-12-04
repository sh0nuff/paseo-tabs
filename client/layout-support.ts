import type { LayoutHandle, LayoutPlacement, LayoutSelection } from "./layout-types.ts";

/** The agent id of the focused tab, or null when no tab is focused or it is not an agent's chat tab. */
export function focusedAgentId(state: LayoutSelection | null | undefined): string | null {
  if (!state || !state.focusedTabId) return null;
  const tab = state.tabs.find((t) => t.id === state.focusedTabId);
  if (!tab || tab.panelId !== "paseo/agent") return null;
  const id = tab.params?.agentId;
  return id === undefined || id === null || id === "" ? null : String(id);
}

/**
 * The chat the user is looking at: the focused tab's agent when it is a chat tab, else (the panel
 * or another non-chat tab has focus) the agent of the active tab of the visible main panes, only
 * when exactly one distinct agent is showing. Null with none or several.
 */
export function visibleAgentId(state: LayoutSelection | null | undefined): string | null {
  if (!state) return null;
  const strict = focusedAgentId(state);
  if (strict) return strict;
  const ids = new Set<string>();
  for (const pane of state.panes) {
    if (pane.kind !== "main" || !pane.activeTabId) continue;
    const tab = state.tabs.find((t) => t.id === pane.activeTabId);
    const id = tab && tab.panelId === "paseo/agent" ? tab.params?.agentId : undefined;
    if (id !== undefined && id !== null && id !== "") ids.add(String(id));
  }
  return ids.size === 1 ? [...ids][0] : null;
}

/** Whether a Pending panel tab is already open in the workspace (ours: bare "pending", or "<plugin>/pending"). */
export function pendingTabOpen(state: LayoutSelection | null | undefined, pluginId?: string): boolean {
  if (!state) return false;
  return state.tabs.some((t) => {
    if (t.panelId === "pending") return true;
    if (!t.panelId.endsWith("/pending")) return false;
    return pluginId ? t.panelId === `${pluginId}/pending` : true;
  });
}

/** A narrow split on the right of the only main pane, or null when the layout is not that simple. */
export function narrowRightPlacement(state: LayoutSelection | null | undefined): LayoutPlacement | null {
  if (!state) return null;
  const main = state.panes.filter((p) => p.kind === "main");
  if (main.length !== 1 || pendingTabOpen(state)) return null;
  const paneId = main.some((p) => p.id === state.focusedPaneId) ? (state.focusedPaneId as string) : main[0].id;
  return { type: "split", paneId, side: "right", size: 0.25 };
}

/** Takes the layout hook from an SDK module, or a function returning null when it has none. */
export function resolveLayoutHook(sdk: unknown): (workspaceId: string, selector: (s: LayoutSelection) => LayoutSelection) => LayoutSelection | null {
  const hook = (sdk as { useWorkspaceLayout?: unknown } | null | undefined)?.useWorkspaceLayout;
  if (typeof hook !== "function") return () => null;
  return (workspaceId, selector) => {
    try {
      return ((hook as (id: string, sel: unknown) => LayoutSelection | null | undefined)(workspaceId, selector)) ?? null;
    } catch {
      return null;
    }
  };
}

export const selectLayout = (s: LayoutSelection): LayoutSelection => ({
  panes: s.panes,
  tabs: s.tabs,
  focusedPaneId: s.focusedPaneId,
  focusedTabId: s.focusedTabId,
});

/** The workspace's layout handle from the client entry, or null when this Paseo has none or throws. */
export function getLayoutHandle(client: unknown, workspaceId: string): LayoutHandle | null {
  try {
    const fn = (client as { workspaceLayout?: unknown } | null | undefined)?.workspaceLayout;
    if (typeof fn !== "function") return null;
    const handle = (fn as (id: string) => unknown).call(client, workspaceId) as LayoutHandle | null | undefined;
    return handle && typeof handle.get === "function" && typeof handle.open === "function" ? handle : null;
  } catch {
    return null;
  }
}

const SETTLE_MS = 15000;

/** Whether the layout has gone far enough that the placement can be decided: a main pane with a tab, or a case that needs no split. */
export function layoutSettled(state: LayoutSelection | null | undefined): boolean {
  if (!state) return false;
  if (pendingTabOpen(state)) return true;
  const main = state.panes.filter((p) => p.kind === "main");
  if (main.length >= 2) return true;
  if (main.length === 0) return false;
  return state.tabs.some((t) => t.paneId === main[0].id) || main[0].tabIds.length > 0;
}

/** Resolves true as soon as `done(handle.get())` holds, false after `ms`. Always unsubscribes. */
function waitFor(handle: LayoutHandle, done: (s: LayoutSelection) => boolean, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let unsub: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const finish = (ok: boolean) => {
      if (over) return;
      over = true;
      if (timer) clearTimeout(timer);
      try {
        unsub?.();
      } catch {
        // ignore
      }
      resolve(ok);
    };
    const check = () => {
      try {
        if (done(handle.get())) finish(true);
      } catch {
        // keep waiting
      }
    };
    try {
      if (typeof handle.subscribe === "function") unsub = handle.subscribe(check);
    } catch {
      // no subscription: only the timeout ends the wait
    }
    timer = setTimeout(() => finish(false), ms);
    check();
  });
}

/** Moves a Pending tab that landed in the chat's pane, the only main pane, into a quarter split on the right. */
export function moveToRightIfBeside(handle: LayoutHandle): boolean {
  try {
    if (typeof handle.move !== "function") return false;
    const state = handle.get();
    const tab = state.tabs.find((t) => t.panelId === "pending" || t.panelId.endsWith("/pending"));
    if (!tab || !tab.paneId) return false;
    const main = state.panes.filter((p) => p.kind === "main");
    if (main.length !== 1 || main[0].id !== tab.paneId) return false;
    if (!state.tabs.some((t) => t.paneId === tab.paneId && t.panelId === "paseo/agent")) return false;
    handle.move(tab.id, { type: "split", paneId: tab.paneId, side: "right", size: 0.25 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens the Pending panel in a narrow split on the right when the setting asks for it and this
 * Paseo can do it; any other case, or any failure, calls `fallback` (the plain openPanel). A new
 * workspace has no chat tab yet, so it waits (up to `settleMs`) for the layout to fill in, and
 * afterwards moves the panel out of the chat's pane if it still landed there.
 */
export async function openPendingPanel(input: {
  client: unknown;
  workspaceId: string;
  panelPlacement: "right" | "default" | undefined;
  fallback: () => void;
  report?: (outcome: string) => void;
  settleMs?: number;
}): Promise<void> {
  const { client, workspaceId, fallback } = input;
  const ms = input.settleMs ?? SETTLE_MS;
  const report = (outcome: string) => {
    try {
      input.report?.(outcome);
    } catch {
      // a report never affects opening
    }
  };
  const safeFallback = () => {
    try {
      fallback();
    } catch {
      // nothing more to try
    }
  };
  if ((input.panelPlacement ?? "right") !== "right") {
    safeFallback();
    report("fallback-tab: placement default");
    return;
  }
  const handle = getLayoutHandle(client, workspaceId);
  if (!handle) {
    safeFallback();
    report("no-layout-api");
    return;
  }
  let waited = false;
  let reason = "";
  try {
    if (!layoutSettled(handle.get())) {
      waited = true;
      await waitFor(handle, layoutSettled, ms);
    }
    const state = handle.get();
    if (pendingTabOpen(state)) {
      report("already-open");
      return;
    }
    const placement = narrowRightPlacement(state);
    if (placement) {
      try {
        await handle.open({ panelId: "pending" }, { placement });
        report(waited ? "waited-then-split-right" : "split-right");
        if (moveToRightIfBeside(handle)) report("moved-to-right");
        return;
      } catch {
        reason = "split open failed";
      }
    } else {
      const main = state.panes.filter((p) => p.kind === "main");
      reason = main.length === 0 ? "no main pane" : main.length > 1 ? "several main panes" : "no placement";
    }
    const s = handle.get();
    reason = `${reason} panes=${s.panes.length} tabs=${s.tabs.length}`;
  } catch (e) {
    reason = `error ${e instanceof Error ? e.message : String(e)}`;
  }
  safeFallback();
  report(waited && reason.startsWith("no main pane") ? `gave-up: ${reason}` : `fallback-tab: ${reason}`);
  try {
    if (await waitFor(handle, (s) => pendingTabOpen(s), Math.min(ms, 3000)) && moveToRightIfBeside(handle)) report("moved-to-right");
  } catch {
    // ignore
  }
}
