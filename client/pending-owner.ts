/** Whether to open the card's owning tab after a send: yes unless it is known to be the focused one. */
export function shouldNavigateToOwner(ownerId: string, focusedId: string | null): boolean {
  return ownerId !== focusedId;
}

/** The owner line is shown only when the cards belong to more than one tab. */
export function showOwnerLine(cards: ReadonlyArray<{ agentId: string }>): boolean {
  return new Set(cards.map((c) => c.agentId)).size > 1;
}

export interface SiblingNote {
  what: string;
  action: string;
  minutes: number;
  agentTitle?: string;
  agentId: string;
}

function trimmed(text: string, fallback: string): string {
  return (text.trim() || fallback).replace(/\.+$/, "");
}

/** Text for the other live tabs of the workspace: which item was picked or closed, and who owns it. */
export function siblingMessage(card: SiblingNote, done: boolean): string {
  const owner = `This item belongs to tab "${card.agentTitle || card.agentId.slice(0, 7)}" (${card.agentId.slice(0, 7)})`;
  const head = `${done ? "Done" : "Picked"} from the panel for another tab: ${trimmed(card.what, "untitled")}. Action: ${trimmed(card.action, "ask the tab")}. About ${card.minutes} min. `;
  return done
    ? `${head}${owner}; it is closing it. Say in one line that you saw it; don't start the work unless it is yours.`
    : `${head}${owner}, which is working on it now. Say in one line that you saw it; don't start the work unless it is yours.`;
}

/** The live tabs to tell: the workspace's open tabs other than the owner, and only when there are two or more tabs. */
export function siblingTargets(liveIds: readonly string[], ownerId: string): string[] {
  const all = new Set(liveIds);
  all.add(ownerId);
  return all.size < 2 ? [] : [...all].filter((id) => id !== ownerId);
}

/**
 * Who gets the informational "for another tab" message. When the focused tab is known: only it,
 * and nobody when it is the owner. When it is not known (older Paseo, or a non-agent tab has the
 * focus): the siblings, as before.
 */
export function noteTargets(liveIds: readonly string[], ownerId: string, focusedId: string | null): string[] {
  if (focusedId === null) return siblingTargets(liveIds, ownerId);
  return focusedId === ownerId ? [] : [focusedId];
}
