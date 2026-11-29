import { test } from "node:test";
import assert from "node:assert/strict";
import { addItem } from "../server/pending-store.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pendingEnabledHandler, pendingListHandler, pendingPickHandler, pendingSearchHandler, pendingUnpickHandler, doneMessage, pickMessage, storeMode } from "../server/pending-rpc.ts";
import { makeHome, tempDir, writeAgent, writeWorkspaces } from "./helpers.ts";

const T0 = new Date("2026-11-26T12:00:00.000Z");
const later = (m: number) => new Date(T0.getTime() + m * 60000);
const W = { kind: "waiting" as const, what: "Install the Jellyfin app on the TV", action: "Open Play Store on the TV, search Jellyfin, sign in", minutes: 5, why: "The TV can't play the new library without it" };

test("pickMessage uses the exact format and fallbacks", () => {
  const card = { agentId: "A", letter: "c", what: W.what, action: W.action, minutes: 5, why: W.why, created: "2026-11-26T12:00:00+00:00", picked: false, status: "open" as const };
  assert.equal(
    pickMessage(card),
    "Picked from the panel: Install the Jellyfin app on the TV. Action: Open Play Store on the TV, search Jellyfin, sign in. About 5 min. Why: The TV can't play the new library without it. (item c) Tell the user in your first line which tab you are (\"A\") so they can find you.",
  );
  assert.match(pickMessage({ ...card, action: "", why: "" }), /Action: ask the tab\. About 5 min\. Why: not given\. \(item c\) Tell the user/);
});

test("doneMessage exact text, and pick with done marks picked", (t) => {
  const card = { agentId: "A", letter: "c", what: "Install the app.", action: "x", minutes: 5, why: "y", created: "2026-11-26T12:00:00+00:00", picked: false, status: "open" as const };
  assert.equal(doneMessage(card), "Done from the panel: Install the app. The user says this is finished. (item c)");
  const dir = tempDir(t);
  addItem(dir, "w", "/c", "A", W, T0);
  assert.equal(pendingPickHandler(dir, "w", "A", "a", T0, true).message, "Done from the panel: Install the Jellyfin app on the TV. The user says this is finished. (item a)");
  assert.equal(pendingListHandler(dir, "w").items[0].picked, true);
});

test("list omits next items, orders oldest first, spans tabs", (t) => {
  const dir = tempDir(t);
  addItem(dir, "w", "/c", "B", { ...W, what: "second" }, later(10));
  addItem(dir, "w", "/c", "A", { ...W, what: "first" }, later(0));
  addItem(dir, "w", "/c", "A", { ...W, kind: "next", what: "later" }, later(5));
  assert.deepEqual(pendingListHandler(dir, "w").items.map((i) => i.what), ["first", "second"]);
});

test("a second pick clears the first and a closed item cannot be picked", (t) => {
  const dir = tempDir(t);
  addItem(dir, "w", "/c", "A", W, T0);
  addItem(dir, "w", "/c", "A", W, T0);
  assert.match(pendingPickHandler(dir, "w", "A", "a", T0).message, /\(item a\) Tell the user/);
  pendingPickHandler(dir, "w", "A", "b", later(1));
  assert.deepEqual(pendingListHandler(dir, "w").items.map((i) => i.picked), [false, true]);
  assert.throws(() => pendingPickHandler(dir, "w", "A", "z", T0), /No item/);
});

test("search finds items across workspaces with names, blank query finds none", (t) => {
  const dir = tempDir(t);
  const home = makeHome(tempDir(t));
  writeWorkspaces(home, [{ workspaceId: "wks_1", cwd: "/x", title: "Media" }]);
  addItem(dir, "wks_1", "/x", "A", W, T0);
  addItem(dir, "wks_2", "/y", "A", { ...W, what: "Other", action: "x", why: "y" }, T0);
  const { hits } = pendingSearchHandler(dir, home, "JELLYFIN");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].workspaceName, "Media");
  assert.equal(pendingSearchHandler(dir, home, "other").hits[0].workspaceName, "wks_2");
  assert.deepEqual(pendingSearchHandler(dir, home, "  ").hits, []);
});

test("a second pick of the same item succeeds and keeps it picked; unpick clears it", (t) => {
  const dir = tempDir(t);
  addItem(dir, "w", "/c", "A", W, T0);
  pendingPickHandler(dir, "w", "A", "a", T0);
  assert.match(pendingPickHandler(dir, "w", "A", "a", T0).message, /\(item a\) Tell the user/);
  assert.deepEqual(pendingUnpickHandler(dir, "w", "A", "a"), { ok: true });
  assert.deepEqual(pendingListHandler(dir, "w").items.map((i) => i.picked), [false]);
  assert.match(pendingPickHandler(dir, "w", "A", "a", T0).message, /\(item a\) Tell the user/);
});

/** A store folder with 1.x history: an item clock beside it. */
function legacyStore(root: string): string {
  const dir = join(root, "pending");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(root, "items-0123abcd.json"), "{}");
  return dir;
}

test("pending.enabled: a fresh install is on, with auto-archive off", (t) => {
  const dir = join(tempDir(t), "pending");
  assert.deepEqual(pendingEnabledHandler(dir), { enabled: true, mode: "pending", autoArchive: false, oneTabPerWorkspace: "off" });
});

test("pending.enabled: a 1.x install is off until the cutover marker, which also turns auto-archive on", (t) => {
  const dir = legacyStore(tempDir(t));
  assert.deepEqual(pendingEnabledHandler(dir), { enabled: false, mode: "tabs-md", autoArchive: false, oneTabPerWorkspace: "off" });
  writeFileSync(join(dir, "cutover"), "");
  assert.deepEqual(pendingEnabledHandler(dir), { enabled: true, mode: "pending", autoArchive: true, oneTabPerWorkspace: "log" });
  assert.deepEqual(pendingEnabledHandler(dir, { autoArchive: false }), { enabled: true, mode: "pending", autoArchive: false, oneTabPerWorkspace: "log" });
});

test("storeMode: the marker forces it on, else the saved mode, else pendingStore, else no 1.x history", (t) => {
  const fresh = join(tempDir(t), "pending");
  assert.equal(storeMode({}, fresh), true);
  assert.equal(storeMode({ mode: "tabs-md" }, fresh), false);
  const dir = legacyStore(tempDir(t));
  assert.equal(storeMode({}, dir), false);
  assert.equal(storeMode({ pendingStore: false }, dir), false);
  assert.equal(storeMode({ pendingStore: true }, dir), true);
  assert.equal(storeMode({ mode: "pending" }, dir), true);
  assert.equal(storeMode({ mode: "tabs-md", pendingStore: true }, dir), false);
  writeFileSync(join(dir, "cutover"), "");
  assert.equal(storeMode({ pendingStore: false }, dir), true);
  assert.equal(storeMode({ mode: "tabs-md" }, dir), true);
});

test("list cards carry created", (t) => {
  const dir = tempDir(t);
  addItem(dir, "w", "/c", "A", W, T0);
  const [card] = pendingListHandler(dir, "w").items;
  assert.equal(Date.parse(card.created), T0.getTime());
});

test("done on an already picked item returns the done message and keeps it picked; a plain re-pick works", (t) => {
  const dir = tempDir(t);
  addItem(dir, "w", "/c", "A", W, T0);
  pendingPickHandler(dir, "w", "A", "a", T0);
  assert.match(pendingPickHandler(dir, "w", "A", "a", T0, true).message, /^Done from the panel: .*\(item a\)$/);
  assert.equal(pendingListHandler(dir, "w").items[0].picked, true);
  assert.match(pendingPickHandler(dir, "w", "A", "a", T0).message, /\(item a\) Tell the user/);
  assert.equal(pendingListHandler(dir, "w").items[0].picked, true);
});

test("list cards carry agentTitle from Paseo state, else the short id", (t) => {
  const dir = tempDir(t);
  const home = makeHome(tempDir(t));
  writeAgent(home, { id: "82d250c1-aaaa", cwd: "/c", title: "Plugin work" });
  addItem(dir, "w", "/c", "82d250c1-aaaa", W, T0);
  addItem(dir, "w", "/c", "437d1c9e-bbbb", W, later(1));
  assert.deepEqual(pendingListHandler(dir, "w", home).items.map((i) => i.agentTitle), ["Plugin work", "437d1c9"]);
  assert.equal(pendingListHandler(dir, "w").items[0].agentTitle, "82d250c");
});
