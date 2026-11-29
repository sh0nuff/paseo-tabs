/** Whether to open the card's owning tab after a send: yes unless it is known to be the focused one. */
export function shouldNavigateToOwner(ownerId: string, focusedId: string | null): boolean {
  return ownerId !== focusedId;
}

/** The owner line is shown only when the cards belong to more than one tab. */
export function showOwnerLine(cards: ReadonlyArray<{ agentId: string }>): boolean {
  return new Set(cards.map((c) => c.agentId)).size > 1;
}
