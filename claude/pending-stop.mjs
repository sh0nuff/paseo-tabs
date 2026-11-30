// Stop hook. It never blocks and never prints: Claude Code shows a block reason as a
// visible message after the reply, which pushed the real conversation off the screen.
// Its one job, with the plugin's autoArchive setting on: when every item in the tab's
// workspace is closed, one was closed since the last time this ran, and the reply's last
// line is "Nothing further waiting on you", an archive is scheduled 10 minutes out, so the
// user can read and answer first. The scheduled run checks everything again, and skips
// if any tab got a message meanwhile. A missing line blocks nothing: the server sweep
// archives regardless. Skipped when the workspace is already archived.
// A tab with no marker yet is only seeded with its newest close, so tabs whose items
// closed before this existed do not archive at their next turn.
// Reconciliation reminders live in the UserPromptSubmit hook (pending-reminder.mjs).
//
// Never fails: any error means no output.

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PENDING_CLI, agentWorkspace, autoArchiveOn, stateRoot, storeFiles, storeOn, workspaceArchived } from "./pending-lib.mjs";

const LINE = "Nothing further waiting on you";
const DELAY_S = 600;

function onlyToolResults(content) {
  return Array.isArray(content) && content.length > 0 && content.every((b) => b && b.type === "tool_result");
}

function readTranscript(path) {
  if (typeof path !== "string") return [];
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** The text of the turn's last assistant message: from the hook input, else the transcript. */
function lastAssistantText(input, turn) {
  if (typeof input.last_assistant_message === "string") return input.last_assistant_message;
  for (let i = turn.length - 1; i >= 0; i--) {
    const e = turn[i];
    if (e.type !== "assistant") continue;
    const content = e.message?.content;
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) continue;
    const text = content.filter((b) => b && b.type === "text").map((b) => b.text).join("\n");
    if (text) return text;
  }
  return "";
}

function markerPath(agentId) {
  return join(stateRoot(), "paseo-tabs", "auto-archive", encodeURIComponent(agentId));
}

/** The newest close this tab already acted on; null when it has no marker yet. */
function lastHandled(agentId) {
  try {
    return readFileSync(markerPath(agentId), "utf8").trim();
  } catch {
    return null;
  }
}

/** True when the last non-empty line of the reply holds the ending line. */
function endsWithLine(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines[lines.length - 1].toLowerCase().includes(LINE.toLowerCase());
}

function setHandled(agentId, stamp) {
  mkdirSync(join(stateRoot(), "paseo-tabs", "auto-archive"), { recursive: true });
  writeFileSync(markerPath(agentId), `${stamp}\n`);
}

function scheduleArchive(agentId) {
  const args = [PENDING_CLI, "auto-archive", "--agent", agentId, "--scheduled", new Date().toISOString()];
  const setenv = ["PATH", "HOME", "XDG_STATE_HOME", "PASEO_HOME", "PASEO_CLI_ROOT"]
    .filter((k) => process.env[k])
    .map((k) => `--setenv=${k}=${process.env[k]}`);
  const unit = `paseo-tabs-archive-${agentId.slice(0, 8)}`;
  const r = spawnSync(
    "systemd-run",
    ["--user", "--quiet", "--collect", `--on-active=${DELAY_S}`, `--unit=${unit}`, ...setenv, process.execPath, ...args],
    { stdio: "ignore", timeout: 10_000 },
  );
  if (r.status === 0) return;
  spawn("sh", ["-c", `sleep ${DELAY_S}; exec "$0" "$@"`, process.execPath, ...args], { detached: true, stdio: "ignore" }).unref();
}

/** Schedules the archive when everything applies; prints nothing. */
function autoArchive(input, turn) {
  const agentId = process.env.PASEO_AGENT_ID;
  if (!agentId || !storeOn() || !autoArchiveOn()) return null;
  const files = storeFiles().filter((f) => f.items.some((i) => i && i.agentId === agentId));
  if (files.length === 0) return null; // this tab never had an item
  const items = files.flatMap((f) => f.items);
  if (items.some((i) => i && i.status === "open")) return null; // something still waits, in this tab or a sibling
  const latest = items
    .map((i) => (i && i.done ? Date.parse(i.done) : NaN))
    .filter(Number.isFinite)
    .reduce((a, b) => Math.max(a, b), 0);
  if (!latest) return null;
  const stamp = new Date(latest).toISOString();
  const handled = lastHandled(agentId);
  if (handled === null) {
    setHandled(agentId, stamp); // first sight of this tab: seed, act on later closes only
    return null;
  }
  if (handled === stamp) return null; // nothing closed since the last archive
  const ws = agentWorkspace(agentId);
  if (ws && workspaceArchived(ws)) return null; // a message ran this tab while archived: it stays archived
  if (endsWithLine(lastAssistantText(input, turn))) {
    setHandled(agentId, stamp);
    scheduleArchive(agentId);
    return null;
  }
  return null;
}

try {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const entries = readTranscript(input.transcript_path);
  let start = 0;
  entries.forEach((e, i) => {
    if (e.type === "user" && !onlyToolResults(e.message?.content)) start = i + 1;
  });
  const turn = entries.slice(start);
  autoArchive(input, turn);
} catch {
  // No output on any error.
}
process.exit(0);
