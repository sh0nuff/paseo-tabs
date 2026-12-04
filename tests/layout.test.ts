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
  assert.deepEqual(opened, [[{ panelId: "pending" }, { placement: { type: "split", paneId: "p1", side: "right", size: 0.25 }, intent: "background" }]]);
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

// --- 2.3.1: wait for the layout, verify placement, report ---
type H = {
  s: LayoutSelection;
  listeners: Array<() => void>;
  unsubbed: number;
  opened: unknown[][];
  moved: unknown[][];
  focused: unknown[];
};
function fake(initial: LayoutSelection, opts: { openAddsTab?: "same-pane" | "none"; stealFocus?: boolean; focusThrows?: boolean } = {}) {
  const h: H = { s: initial, listeners: [], unsubbed: 0, opened: [], moved: [], focused: [] };
  const set = (s: LayoutSelection) => {
    h.s = s;
    [...h.listeners].forEach((l) => l());
  };
  const handle = {
    get: () => h.s,
    subscribe: (l: () => void) => {
      h.listeners.push(l);
      return () => {
        h.unsubbed++;
        h.listeners = h.listeners.filter((x) => x !== l);
      };
    },
    open: (...a: unknown[]) => {
      h.opened.push(a);
      if (opts.openAddsTab === "same-pane") {
        set({ ...h.s, tabs: [...h.s.tabs, { id: "tp", paneId: "p1", panelId: "paseo-tabs/pending", params: {} }] });
      }
      if (opts.stealFocus) {
        set({
          ...h.s,
          panes: [...h.s.panes, { id: "p2", kind: "main", tabIds: ["tp"], activeTabId: "tp" }],
          tabs: [...h.s.tabs, { id: "tp", paneId: "p2", panelId: "paseo-tabs/pending", params: {} }],
          focusedPaneId: "p2",
          focusedTabId: "tp",
        });
      }
      return { tabId: "tp", paneId: "p1" };
    },
    move: (...a: unknown[]) => {
      h.moved.push(a);
      if (opts.stealFocus) set({ ...h.s, focusedPaneId: "p2", focusedTabId: "tp" });
    },
    focus: (id: unknown) => {
      if (opts.focusThrows) throw new Error("focus failed");
      h.focused.push(id);
    },
  };
  return { h, set, client: { workspaceLayout: () => handle } };
}
const empty = (): LayoutSelection => ({ panes: [], tabs: [], focusedPaneId: null, focusedTabId: null });
const QUARTER = { type: "split", paneId: "p1", side: "right", size: 0.25 };

test("openPendingPanel: layout fills in later, opens one split right, unsubscribes", async () => {
  const { h, set, client } = fake(empty());
  const reports: string[] = [];
  const p = openPendingPanel({ client, workspaceId: "w", panelPlacement: "right", fallback: () => assert.fail("no fallback"), report: (o) => reports.push(o), settleMs: 2000 });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(h.opened.length, 0);
  set({ ...empty(), panes: [{ id: "p1", kind: "main", tabIds: [], activeTabId: null }], focusedPaneId: "p1" });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(h.opened.length, 0, "a pane without a tab is not settled");
  set(state());
  await p;
  assert.deepEqual(h.opened, [[{ panelId: "pending" }, { placement: QUARTER, intent: "background" }]]);
  assert.deepEqual(reports, ["waited-then-split-right"]);
  assert.equal(h.unsubbed, 1);
  assert.equal(h.listeners.length, 0);
});

test("openPendingPanel: layout never fills in: fallback once, gave-up report, no crash", async () => {
  const { h, client } = fake(empty());
  const reports: string[] = [];
  let fell = 0;
  await openPendingPanel({ client, workspaceId: "w", panelPlacement: "right", fallback: () => void fell++, report: (o) => reports.push(o), settleMs: 20 });
  assert.equal(fell, 1);
  assert.equal(h.opened.length, 0);
  assert.match(reports[0], /^gave-up: no main pane panes=0 tabs=0$/);
  assert.equal(h.unsubbed, 2, "both waits unsubscribe");
});

test("openPendingPanel: fallback tab landing in the chat's pane is moved to a quarter split", async () => {
  const two = state({ panes: [{ id: "p1", kind: "main", tabIds: ["t1"], activeTabId: "t1" }, { id: "p2", kind: "main", tabIds: [], activeTabId: null }] });
  const { h, set, client } = fake(two);
  // fallback adds the pending tab in p1, then the second pane goes away: only one main pane remains
  const reports: string[] = [];
  await openPendingPanel({
    client, workspaceId: "w", panelPlacement: "right", settleMs: 50, report: (o) => reports.push(o),
    fallback: () => set(state({ tabs: [agentTab("t1", "a"), { id: "tp", paneId: "p1", panelId: "pending", params: {} }] })),
  });
  assert.deepEqual(h.moved, [["tp", QUARTER]]);
  assert.ok(reports.includes("moved-to-right"));
});

test("openPendingPanel: split open that still lands beside the chat is moved", async () => {
  const { h, client } = fake(state(), { openAddsTab: "same-pane" });
  await openPendingPanel({ client, workspaceId: "w", panelPlacement: "right", fallback: () => assert.fail("no fallback"), settleMs: 50 });
  assert.deepEqual(h.moved, [["tp", QUARTER]]);
});

test("openPendingPanel: two main panes, default placement, or Pending already open never move", async () => {
  const pend = { id: "tp", paneId: "p1", panelId: "pending", params: {} };
  const twoPanes = state({ panes: [{ id: "p1", kind: "main", tabIds: ["t1", "tp"], activeTabId: "t1" }, { id: "p2", kind: "main", tabIds: [], activeTabId: null }], tabs: [agentTab("t1", "a"), pend] });
  const a = fake(twoPanes);
  await openPendingPanel({ client: a.client, workspaceId: "w", panelPlacement: "right", fallback: () => assert.fail("not open again"), settleMs: 20 });
  assert.equal(a.h.moved.length + a.h.opened.length, 0);

  const b = fake(state({ tabs: [agentTab("t1", "a"), pend] }));
  let fell = 0;
  const rep: string[] = [];
  await openPendingPanel({ client: b.client, workspaceId: "w", panelPlacement: "default", fallback: () => void fell++, report: (o) => rep.push(o), settleMs: 20 });
  assert.equal(fell, 1);
  assert.equal(b.h.moved.length, 0);

  const c = fake(state({ tabs: [agentTab("t1", "a"), pend] }));
  await openPendingPanel({ client: c.client, workspaceId: "w", panelPlacement: "right", fallback: () => assert.fail("already open"), report: (o) => rep.push(o), settleMs: 20 });
  assert.equal(c.h.opened.length + c.h.moved.length, 0);
  assert.ok(rep.includes("already-open"));
});

test("openPendingPanel: a throwing move or report changes nothing", async () => {
  const { client } = fake(state(), { openAddsTab: "same-pane" });
  const h = (client.workspaceLayout() as unknown as { move: () => void });
  h.move = () => { throw new Error("no"); };
  await openPendingPanel({ client, workspaceId: "w", panelPlacement: "right", fallback: () => assert.fail("x"), report: () => { throw new Error("r"); }, settleMs: 20 });
});

// --- 2.3.2: keep the focus on the chat's pane ---
const run = (f: ReturnType<typeof fake>, reports: string[]) =>
  openPendingPanel({ client: f.client, workspaceId: "w", panelPlacement: "right", fallback: () => assert.fail("no fallback"), report: (o) => reports.push(o), settleMs: 50 });

test("openPendingPanel: opens with intent background", async () => {
  const f = fake(state());
  await run(f, []);
  assert.equal((f.h.opened[0][1] as { intent: string }).intent, "background");
});

test("openPendingPanel: focus stolen by the new pane goes back to the previous tab", async () => {
  const f = fake(state(), { stealFocus: true });
  const reports: string[] = [];
  await run(f, reports);
  assert.deepEqual(f.h.focused, ["t1"]);
  assert.ok(reports.some((r) => r === "refocused-left: focusedPane=p2 pendingPane=p2"), reports.join("|"));
});

test("openPendingPanel: previous tab gone, the old pane's active tab gets the focus", async () => {
  const s0 = state({ panes: [{ id: "p1", kind: "main", tabIds: ["t1", "t9"], activeTabId: "t9" }], tabs: [agentTab("t1", "a"), agentTab("t9", "b")], focusedTabId: "gone" });
  const f = fake(s0, { stealFocus: true });
  await run(f, []);
  assert.deepEqual(f.h.focused, ["t9"]);
});

test("openPendingPanel: focus that stayed is left alone and reported focus-kept", async () => {
  const f = fake(state());
  const reports: string[] = [];
  f.client.workspaceLayout().open = () => {
    // new pane, focus stays
    f.set({ ...f.h.s, panes: [...f.h.s.panes, { id: "p2", kind: "main", tabIds: ["tp"], activeTabId: "tp" }], tabs: [...f.h.s.tabs, { id: "tp", paneId: "p2", panelId: "paseo-tabs/pending", params: {} }] });
    return { tabId: "tp", paneId: "p2" };
  };
  await run(f, reports);
  assert.deepEqual(f.h.focused, []);
  assert.ok(reports.includes("focus-kept: focusedPane=p1 pendingPane=p2"), reports.join("|"));
});

test("openPendingPanel: no previous focus does nothing", async () => {
  const f = fake(state({ focusedPaneId: null, focusedTabId: null }), { stealFocus: true });
  const reports: string[] = [];
  await run(f, reports);
  assert.deepEqual(f.h.focused, []);
  assert.ok(!reports.some((r) => r.startsWith("refocused") || r.startsWith("focus-kept")));
});

test("openPendingPanel: the move path restores focus too", async () => {
  const f = fake(state(), { openAddsTab: "same-pane" });
  const h = f.client.workspaceLayout() as unknown as { move: (...a: unknown[]) => void; focus: (id: unknown) => void };
  h.move = (...a: unknown[]) => {
    f.h.moved.push(a);
    f.set({
      ...f.h.s,
      panes: [{ id: "p1", kind: "main", tabIds: ["t1"], activeTabId: "t1" }, { id: "p2", kind: "main", tabIds: ["tp"], activeTabId: "tp" }],
      tabs: f.h.s.tabs.map((t) => (t.id === "tp" ? { ...t, paneId: "p2" } : t)),
      focusedPaneId: "p2",
      focusedTabId: "tp",
    });
  };
  h.focus = (id) => void f.h.focused.push(id);
  const reports: string[] = [];
  await run(f, reports);
  assert.equal(f.h.moved.length, 1);
  assert.ok(f.h.focused.length >= 1 && f.h.focused.every((x) => x === "t1"), String(f.h.focused));
  assert.equal(f.h.focused.at(-1), "t1");
  assert.ok(reports.includes("moved-to-right"));
  assert.ok(reports.some((r) => r.startsWith("refocused-left")));
});

test("openPendingPanel: a throwing focus never throws out", async () => {
  const f = fake(state(), { stealFocus: true, focusThrows: true });
  await run(f, []);
});
