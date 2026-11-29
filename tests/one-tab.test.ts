import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { REFUSAL, oneTabHook } from "../server/one-tab.ts";
import { oneTabFor, resolveOneTab } from "../server/install-state.mjs";
import { gitInit, makeHome, tempDir, writeAgent, writeWorkspaces } from "./helpers.ts";

const WS = "wks_1111111aaaaaaa";

function setup(t: { after: (fn: () => void) => void }, agents: Record<string, unknown>[] = []) {
  const root = tempDir(t);
  const home = makeHome(root);
  const repo = gitInit(join(root, "repo"));
  writeWorkspaces(home, [{ workspaceId: WS, cwd: repo, title: "One" }]);
  for (const a of agents) writeAgent(home, { cwd: repo, ...a } as never);
  return { home, repo };
}
const logFiles = new Map<string, string>();
const hook = (home: string, extra: { mode?: "off" | "log" | "on"; dryRun?: boolean } = {}) => {
  const logFile = join(home, "one-tab.log");
  logFiles.set(home, logFile);
  return oneTabHook({ mode: () => extra.mode ?? "on", home, logFile, dryRun: () => extra.dryRun === true });
};
const logOf = (home: string) => (existsSync(logFiles.get(home)!) ? readFileSync(logFiles.get(home)!, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
const run = (h: ReturnType<typeof hook>, request: Record<string, unknown>) => h({ request: { workspaceId: WS, config: {}, ...request } });

test("a second top-level agent in a workspace with a live tab is refused with the message", async (t) => {
  const { home } = setup(t, [{ id: "a1", lastStatus: "idle" }]);
  await assert.rejects(run(hook(home), {}), { message: REFUSAL });
  assert.match(REFUSAL, /^This workspace already has a chat tab\. Start a fresh workspace with a single tab for a new task\.$/);
});

test("the first agent of a workspace with no live agents is allowed", async (t) => {
  const { home } = setup(t);
  assert.equal(await run(hook(home), {}), undefined);
});

test("archived and closed agents do not count", async (t) => {
  const { home } = setup(t, [
    { id: "a1", archivedAt: "2026-11-01T00:00:00.000Z" },
    { id: "a2", lastStatus: "closed" },
  ]);
  assert.equal(await run(hook(home), {}), undefined);
});

test("subagents already in the workspace do not count, and a request with a parent is exempt", async (t) => {
  const { home } = setup(t, [{ id: "s1", labels: { "paseo.parent-agent-id": "x" } }]);
  assert.equal(await run(hook(home), {}), undefined);
  const live = setup(t, [{ id: "a1" }]);
  for (const extra of [
    { labels: { "paseo.parent-agent-id": "p" } },
    { config: { labels: { "paseo.parent-agent-id": "p" } } },
    { parentAgentId: "p" },
  ]) {
    assert.equal(await run(hook(live.home), extra), undefined);
  }
});

test("the escape label or metadata, and background agents, are exempt", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  assert.equal(await run(hook(home), { metadata: { "tabs/allow-extra-tab": "true" } }), undefined);
  assert.equal(await run(hook(home), { labels: { "tabs/allow-extra-tab": "true" } }), undefined);
  assert.equal(await run(hook(home), { background: true }), undefined);
  await assert.rejects(run(hook(home), { metadata: { "tabs/allow-extra-tab": "false" } }));
});

test("a missing or unknown workspace is allowed", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  assert.equal(await run(hook(home), { workspaceId: null }), undefined);
  assert.equal(await run(hook(home), { workspaceId: "wks_unknown" }), undefined);
});

test("another workspace's tab does not count", async (t) => {
  const { home } = setup(t, [{ id: "a1", workspaceId: "wks_other" }]);
  assert.equal(await run(hook(home), {}), undefined);
});

test("when the setting is off nothing is refused", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  assert.equal(await run(hook(home, { mode: "off" }), {}), undefined);
});

test("an internal error allows the creation", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  const err = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = err;
  });
  const boom = oneTabHook({ mode: () => { throw new Error("bug"); }, home, logFile: join(home, "x.log"), dryRun: () => false });
  assert.equal(await boom({ request: { workspaceId: WS } }), undefined);
  // a request whose fields throw on read
  const bad = { get workspaceId(): string { throw new Error("bug"); } };
  assert.equal(await hook(home)({ request: bad as never }), undefined);
});

test("log mode refuses nothing and writes one JSON line per create with a live tab, with keys and the decision", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  const h = hook(home, { mode: "log" });
  assert.equal(await run(h, { metadata: { b: 1, a: 2 }, labels: { x: "y" } }), undefined);
  assert.equal(await run(h, { parentAgentId: "p" }), undefined);
  const lines = logOf(home);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].decision, "would refuse");
  assert.equal(lines[0].mode, "log");
  assert.equal(lines[0].liveTabs, 1);
  assert.equal(lines[0].parentDetected, false);
  assert.deepEqual(lines[0].requestKeys, ["config", "labels", "metadata", "workspaceId"]);
  assert.deepEqual(lines[0].configKeys, []);
  assert.deepEqual(lines[0].labels, { x: "y" });
  assert.deepEqual(lines[0].metadata, { b: 1, a: 2 });
  assert.equal(lines[1].parentDetected, true);
  assert.equal(lines[1].decision, "allow: parent");
});

test("log mode writes nothing for a workspace with no live tab, and off writes nothing", async (t) => {
  const empty = setup(t);
  await run(hook(empty.home, { mode: "log" }), {});
  assert.deepEqual(logOf(empty.home), []);
  const { home } = setup(t, [{ id: "a1" }]);
  await run(hook(home, { mode: "off" }), {});
  assert.deepEqual(logOf(home), []);
});

test("on mode logs the refusal too, and dry run logs it as a dry run without refusing", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  await assert.rejects(run(hook(home), {}));
  assert.equal(logOf(home)[0].decision, "refuse");
  assert.equal(await run(hook(home, { dryRun: true }), {}), undefined);
  assert.equal(logOf(home)[1].mode, "on (dry run)");
  assert.equal(logOf(home)[1].decision, "would refuse");
});

test("an unwritable log never blocks", async (t) => {
  const { home } = setup(t, [{ id: "a1" }]);
  const err = console.error;
  console.error = () => {};
  t.after(() => { console.error = err; });
  const h = oneTabHook({ mode: () => "log", home, logFile: join(home, "agents", "some-folder", "a1.json", "x", "log"), dryRun: () => false });
  assert.equal(await run(h, {}), undefined);
});

test("the setting defaults to log with the cut-over marker, off without, and a saved value wins", (t) => {
  assert.equal(resolveOneTab({}, { cutover: true }), "log");
  assert.equal(resolveOneTab({}, { cutover: false }), "off");
  assert.equal(resolveOneTab({ oneTabPerWorkspace: "off" }, { cutover: true }), "off");
  assert.equal(resolveOneTab({ oneTabPerWorkspace: "on" }, { cutover: false }), "on");
  const dir = join(tempDir(t), "pending");
  mkdirSync(dir, { recursive: true });
  assert.equal(oneTabFor(dir, {}), "off");
  writeFileSync(join(dir, "cutover"), "");
  assert.equal(oneTabFor(dir, {}), "log");
  assert.equal(oneTabFor(dir, { oneTabPerWorkspace: "off" }), "off");
});
