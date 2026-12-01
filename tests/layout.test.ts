import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleAgentId, focusedAgentId, getLayoutHandle, narrowRightPlacement, openPendingPanel, pendingTabOpen, resolveLayoutHook } from "../client/layout-support.ts";
import { noteTargets } from "../client/pending-owner.ts";
import type { LayoutSelection } from "../client/layout-types.ts";

const agentTab = (id: string, agentId: string, paneId = "p1") => ({ id, paneId, panelId: "paseo/agent", params: { agentId } });
const state = (over: Partial<LayoutSelection> = {}): LayoutSelection => ({
  panes: [{ id: "p1", kind: "main", tabIds: ["t1"], activeTabId: "t1" }],
  tabs: [agentTab("t1", "agent-1")],
  focusedPaneId: "p1",
  focusedTabId: "t1",
  ...over,
});

test("focusedAgentId: agent tab, non-agent tab, none, numeric id", () => {
  assert.equal(focusedAgentId(state()), "agent-1");
  assert.equal(focusedAgentId(state({ tabs: [{ id: "t1", paneId: "p1", panelId: "pending", params: {} }] })), null);
  assert.equal(focusedAgentId(state({ focusedTabId: null })), null);
  assert.equal(focusedAgentId(state({ focusedTabId: "gone" })), null);
  assert.equal(focusedAgentId(state({ tabs: [agentTab("t1", 42 as unknown as string)] })), "42");
  assert.equal(focusedAgentId(null), null);
});

test("pendingTabOpen: bare id, plugin-qualified id, other panels", () => {
  const withPanel = (panelId: string) => state({ tabs: [agentTab("t1", "a"), { id: "t2", paneId: "p1", panelId, params: {} }] });
  assert.equal(pendingTabOpen(state()), false);
  assert.equal(pendingTabOpen(withPanel("pending")), true);
  assert.equal(pendingTabOpen(withPanel("paseo-tabs/pending")), true);
  assert.equal(pendingTabOpen(withPanel("paseo-tabs/pending"), "paseo-tabs"), true);
  assert.equal(pendingTabOpen(withPanel("other/pending"), "paseo-tabs"), false);
  assert.equal(pendingTabOpen(withPanel("paseo-tabs/tabs")), false);
  assert.equal(pendingTabOpen(null), false);
});

test("narrowRightPlacement: one pane yes; two panes, Pending open, unknown no", () => {
  assert.deepEqual(narrowRightPlacement(state()), { type: "split", paneId: "p1", side: "right", size: 0.25 });
  assert.deepEqual(narrowRightPlacement(state({ focusedPaneId: null })), { type: "split", paneId: "p1", side: "right", size: 0.25 });
  const two = state({ panes: [{ id: "p1", kind: "main", tabIds: [], activeTabId: null }, { id: "p2", kind: "main", tabIds: [], activeTabId: null }] });
  assert.equal(narrowRightPlacement(two), null);
  const explorer = state({ panes: [{ id: "p1", kind: "main", tabIds: [], activeTabId: null }, { id: "e", kind: "explorer", tabIds: [], activeTabId: null }], focusedPaneId: "e" });
  assert.deepEqual(narrowRightPlacement(explorer), { type: "split", paneId: "p1", side: "right", size: 0.25 });
  assert.equal(narrowRightPlacement(state({ tabs: [agentTab("t1", "a"), { id: "t2", paneId: "p1", panelId: "pending", params: {} }] })), null);
  assert.equal(narrowRightPlacement(null), null);
  assert.equal(narrowRightPlacement(state({ panes: [] })), null);
});

test("resolveLayoutHook: SDK without the hook returns null and does not throw", () => {
  assert.equal(resolveLayoutHook({})("w1", (s) => s), null);
  assert.equal(resolveLayoutHook(undefined)("w1", (s) => s), null);
  assert.equal(resolveLayoutHook({ useWorkspaceLayout: "nope" })("w1", (s) => s), null);
});

test("resolveLayoutHook: uses the hook, passes the selector, and swallows a throw", () => {
  const s = state();
  const calls: unknown[][] = [];
  const hook = resolveLayoutHook({ useWorkspaceLayout: (...a: unknown[]) => (calls.push(a), (a[1] as (x: LayoutSelection) => unknown)(s)) });
  assert.deepEqual(hook("w1", (x) => ({ ...x, focusedTabId: "z" }))?.focusedTabId, "z");
  assert.equal(calls[0][0], "w1");
  const throwing = resolveLayoutHook({ useWorkspaceLayout: () => { throw new Error("PluginWorkspaceUnavailableError"); } });
  assert.equal(throwing("nope", (x) => x), null);
});

test("getLayoutHandle: missing, throwing, malformed, good", () => {
  const handle = { get: () => state(), open: () => undefined };
  assert.equal(getLayoutHandle({}, "w"), null);
  assert.equal(getLayoutHandle(null, "w"), null);
  assert.equal(getLayoutHandle({ workspaceLayout: () => { throw new Error("unknown workspace"); } }, "w"), null);
  assert.equal(getLayoutHandle({ workspaceLayout: () => ({}) }, "w"), null);
  assert.equal(getLayoutHandle({ workspaceLayout: () => handle }, "w"), handle);
});

test("openPendingPanel: right placement opens through the handle", async () => {
  const opened: unknown[][] = [];
  let fell = 0;
  const client = { workspaceLayout: () => ({ get: () => state(), open: (...a: unknown[]) => void opened.push(a) }) };
  openPendingPanel({ client, workspaceId: "w", panelPlacement: "right", fallback: () => void fell++ });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(opened, [[{ panelId: "pending" }, { placement: { type: "split", paneId: "p1", side: "right", size: 0.25 } }]]);
  assert.equal(fell, 0);
});

test("openPendingPanel: default setting, no hook, two panes, or a failing open fall back", async () => {
  const run = async (client: unknown, panelPlacement: "right" | "default" | undefined) => {
    let fell = 0;
    openPendingPanel({ client, workspaceId: "w", panelPlacement, fallback: () => void fell++ });
    await new Promise((r) => setTimeout(r, 0));
    return fell;
  };
  const good = { workspaceLayout: () => ({ get: () => state(), open: () => undefined }) };
  assert.equal(await run(good, "default"), 1);
  assert.equal(await run({}, "right"), 1);
  assert.equal(await run({}, undefined), 1);
  const two = state({ panes: [{ id: "p1", kind: "main", tabIds: [], activeTabId: null }, { id: "p2", kind: "main", tabIds: [], activeTabId: null }] });
  assert.equal(await run({ workspaceLayout: () => ({ get: () => two, open: () => undefined }) }, "right"), 1);
  assert.equal(await run({ workspaceLayout: () => ({ get: () => state(), open: () => { throw new Error("no splits"); } }) }, "right"), 1);
  assert.equal(await run({ workspaceLayout: () => ({ get: () => state(), open: () => Promise.reject(new Error("x")) }) }, "right"), 1);
});

test("noteTargets: focused other tab only, owner focused none, unknown keeps siblings", () => {
  const live = ["a", "b", "c"];
  assert.deepEqual(noteTargets(live, "a", "b"), ["b"]);
  assert.deepEqual(noteTargets(live, "a", "a"), []);
  assert.deepEqual(noteTargets(live, "a", null), ["b", "c"]);
  assert.deepEqual(noteTargets(["a"], "a", null), []);
});

test("visibleAgentId: chat focused, panel focused beside one chat, two chats, none", () => {
  assert.equal(visibleAgentId(state()), "agent-1");
  const split = (tabs: LayoutSelection["tabs"], active: [string, string]) => ({
    panes: [
      { id: "p1", kind: "main" as const, tabIds: [], activeTabId: active[0] },
      { id: "p2", kind: "main" as const, tabIds: [], activeTabId: active[1] },
    ],
    tabs,
    focusedPaneId: "p2",
    focusedTabId: "pend",
  });
  const pend = { id: "pend", paneId: "p2", panelId: "paseo-tabs/pending", params: {} };
  assert.equal(visibleAgentId(split([agentTab("c1", "A"), pend], ["c1", "pend"])), "A");
  assert.equal(visibleAgentId(split([agentTab("c1", "A"), agentTab("c2", "B", "p2"), pend], ["c1", "c2"])), null);
  assert.equal(visibleAgentId(split([agentTab("c1", "A"), agentTab("c2", "A", "p2"), pend], ["c1", "c2"])), "A");
  assert.equal(visibleAgentId(split([pend], ["pend", "pend"])), null);
  assert.equal(visibleAgentId(null), null);
});
