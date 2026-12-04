import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * Asks to open the Pending panel in a new workspace. Answers `claimed: true` only for the first
 * ask per workspace across all devices, and only in Pending panel mode; the caller opens the panel then.
 */
export const panelOpenClaim = defineRpc({
  name: "pending.panel-open-claim",
  input: z.object({ workspaceId: z.string() }),
  output: z.object({ claimed: z.boolean() }),
});

/** Diagnostics: the client says how opening the panel in a new workspace ended; the server logs it. */
export const autoOpenReport = defineRpc({
  name: "autoopen.report",
  input: z.object({ workspaceId: z.string(), outcome: z.string() }),
  output: z.object({ ok: z.boolean() }),
});
