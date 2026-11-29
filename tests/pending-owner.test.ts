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
