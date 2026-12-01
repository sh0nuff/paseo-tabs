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

/**
 * Opens the Pending panel in a narrow split on the right when the setting asks for it and this
 * Paseo can do it; any other case, or any failure, calls `fallback` (the plain openPanel).
 */
export function openPendingPanel(input: {
  client: unknown;
  workspaceId: string;
  panelPlacement: "right" | "default" | undefined;
  fallback: () => void;
}): void {
  const { client, workspaceId, fallback } = input;
  if ((input.panelPlacement ?? "right") === "right") {
    try {
      const handle = getLayoutHandle(client, workspaceId);
      const placement = handle ? narrowRightPlacement(handle.get()) : null;
      if (handle && placement) {
        void Promise.resolve()
          .then(() => handle.open({ panelId: "pending" }, { placement }))
          .catch(() => fallback());
        return;
      }
    } catch {
      // fall through to the plain open
    }
  }
  fallback();
}
