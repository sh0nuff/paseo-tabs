// Minimal local copies of the workspace layout types Paseo added in getpaseo/paseo pull request
// #11328. The installed @getpaseo/plugin SDK (0.17.5) does not export them, so they are declared
// here and the real hook is looked up at run time (see use-layout-state.ts).

export interface LayoutPane {
  id: string;
  kind: "main" | "explorer";
  tabIds: string[];
  activeTabId: string | null;
}

export interface LayoutTab {
  id: string;
  paneId: string;
  panelId: string;
  params: Record<string, string | number>;
  locations?: unknown;
  title?: string;
  modified?: boolean;
}

export interface LayoutState {
  panes: LayoutPane[];
  tabs: LayoutTab[];
  focusedPaneId: string | null;
  focusedTabId: string | null;
  explorer?: { visible: boolean };
}

export type LayoutPlacement =
  | { type: "focused" }
  | { type: "pane"; paneId: string }
  | { type: "beside" }
  | { type: "split"; paneId: string; side: "left" | "right" | "top" | "bottom"; size?: number }
  | { type: "explorer" };

export interface LayoutHandle {
  get(): LayoutState;
  open(target: { panelId: string; params?: Record<string, string | number> }, options?: { placement?: LayoutPlacement; intent?: string }): unknown;
  /** Present from Paseo 0.19. */
  subscribe?(listener: (event: unknown) => void): () => void;
  move?(tabId: string, placement: LayoutPlacement): unknown;
  focus?(tabId: string): unknown;
}

/** The part of the selected state the plugin reads. */
export type LayoutSelection = Pick<LayoutState, "panes" | "tabs" | "focusedPaneId" | "focusedTabId">;
