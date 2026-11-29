import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldNavigateToOwner, showOwnerLine } from "../client/pending-owner.ts";

test("owner line shows only with more than one tab", () => {
  assert.equal(showOwnerLine([]), false);
  assert.equal(showOwnerLine([{ agentId: "A" }, { agentId: "A" }]), false);
  assert.equal(showOwnerLine([{ agentId: "A" }, { agentId: "B" }]), true);
});

test("navigates unless the owner is the focused tab", () => {
  assert.equal(shouldNavigateToOwner("A", "B"), true);
  assert.equal(shouldNavigateToOwner("A", null), true);
  assert.equal(shouldNavigateToOwner("A", "A"), false);
});

import { siblingMessage, siblingTargets } from "../client/pending-owner.ts";
const note = { what: "Install the app.", action: "Open Play Store", minutes: 5, agentTitle: "Plugin work", agentId: "82d250c1-aaaa" };

test("sibling message texts", () => {
  assert.equal(
    siblingMessage(note, false),
    'Picked from the panel for another tab: Install the app. Action: Open Play Store. About 5 min. This item belongs to tab "Plugin work" (82d250c), which is working on it now. Say in one line that you saw it; don\'t start the work unless it is yours.',
  );
  assert.match(siblingMessage({ ...note, agentTitle: undefined }, true), /^Done from the panel for another tab: .*tab "82d250c" \(82d250c\); it is closing it\./);
});

test("siblings: other live tabs, none when only one tab", () => {
  assert.deepEqual(siblingTargets(["A", "B", "C"], "A"), ["B", "C"]);
  assert.deepEqual(siblingTargets(["A"], "A"), []);
  assert.deepEqual(siblingTargets([], "A"), []);
  assert.deepEqual(siblingTargets(["B"], "A"), ["B"]);
});
