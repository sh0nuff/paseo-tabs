import * as sdk from "@getpaseo/plugin/client";
import { resolveLayoutHook, selectLayout } from "./layout-support.ts";
import type { LayoutSelection } from "./layout-types.ts";

export { getLayoutHandle } from "./layout-support.ts";

// Chosen once at module load, so the same hook runs on every render. Paseo releases before
// pull request #11328 have no useWorkspaceLayout, and the hook is then a function returning null.
const layoutHook = resolveLayoutHook(sdk);

/** The panes, tabs and focus of a workspace, or null when this Paseo has no layout hook or it throws. */
export function useLayoutState(workspaceId: string): LayoutSelection | null {
  return layoutHook(workspaceId, selectLayout);
}
