# Changelog

## 2.3.2

- Fix: opening the Pending panel in the right-hand split took the focus, so a chat created next opened in that narrow right pane beside Pending, leaving the left pane empty. The panel now opens with intent "background", and if the focus still ends up in the Pending pane (after the open, or after the move into the quarter split) it is put back on the tab, or that pane's active tab, that had it before. Reported through `autoopen.report` as `refocused-left` or `focus-kept`, with `focusedPane=<id> pendingPane=<id>`.

## 2.3.1

- Fix: in a brand-new workspace the Pending panel opened as a second tab beside the chat instead of the quarter-width column on the right. It opened about 70 ms after creation, before the layout had a main pane or chat tab, so no split could be placed. The panel now waits for the layout to settle (subscribes to layout changes, up to 15 seconds, then proceeds with what exists), and after any open moves the Pending tab into a quarter split on the right if it still shares the only main pane with a chat. It never moves it with two or more main panes, with placement "Paseo's default", or when the panel was already open.
- New diagnostics: the client reports how each automatic open ended (`split-right`, `waited-then-split-right`, `fallback-tab`, `moved-to-right`, `no-layout-api`, `already-open`, `gave-up: <reason> panes=N tabs=M`) through the RPC `autoopen.report`; the server appends one JSON line per report to `<state>/paseo-tabs/auto-open.log`, keeping the last 200. A failed report never affects opening.

## 2.3.0

- Needs Paseo with pull request #11328 (released after 0.18.2) for both items below; on older Paseo the plugin detects the missing layout API at run time and behaves as 2.2.3.
- New setting "Where the Pending panel opens" (`panelPlacement`: Narrow column on the right, the default, or Paseo's default placement). When the panel opens by itself in a new workspace that has a single pane and no Pending panel yet, it opens as a quarter-width split on the right of the chat. Any failure falls back to the plain open.
- A pick or "Mark done" on a card owned by another tab now sends the informational "for another tab" message only to the chat you are looking at (the focused chat tab, or, when the Pending panel has the focus, the one chat showing in the visible panes), none when that chat is the owner, and the owner's tab is not opened when it is already in front. With no chat or several showing, or on older Paseo, every other live tab is told as before.
- New `client/layout-support.ts` (pure helpers), `client/use-layout-state.ts` and `client/layout-types.ts` (local types, no import of an SDK export that may not exist).

## 2.2.3

- Restoring an archived workspace works on Paseo CLI 0.18.2, which no longer ships `dist/utils/client.js` and `daemon-target.js`. The restore now uses Paseo's public `@getpaseo/client` package (found in the CLI's `node_modules`, else the folder beside the CLI), connecting to the daemon address in `<paseo home>/config.json` with the CLI's client id and local credential. A missing package gives an error naming `PASEO_CLI_ROOT`.
- The sweep and `auto-archive` no longer archive a workspace that a schedule creates tabs in. A schedule that has not completed or expired (active or paused) exempts every workspace it names, through `target.config.workspaceId` or a `wks_...` id in its prompt. A shared working folder alone exempts nothing. The reason reads `schedule "<name>" creates tabs in this workspace`.
- Checked end to end on Paseo CLI 0.18.2: with a workspace archived, adding an item waiting on you through `pending.ts add` restored the workspace and its tab.

## 2.2.2

- The Claude Code Stop hook never blocks and never prints. Claude Code showed its block reasons ("reconcile your pending list", "End your reply with the line: Nothing further waiting on you") as visible messages after the reply, which pushed the real conversation off the screen. Both block paths are gone.
- The hook keeps its silent job: with auto-archive on and the closing line as the reply's last line, it schedules the delayed archive as before. A missing line blocks nothing, since the server sweep archives regardless.
- The UserPromptSubmit reminder (invisible context) now also says: "If nothing is left waiting on the user, end your reply with the line: Nothing further waiting on you." Only with auto-archive on.

## 2.2.1

- Settings text and README for "One chat tab per workspace" now say plainly that tabs started by an agent or a schedule in an occupied workspace are refused too, since Paseo does not say which new tabs are subagents.
- New screenshot of the Pending panel.
- Wording: README, OVERVIEW, settings text and plugin descriptions now say the Paseo plugin gives every provider the tools and the rule, and that Claude is only needed for the optional Claude Code extras. README no longer says other providers get no tools, and states that Claude tabs are the best tested.

## 2.2.0

- New setting "One chat tab per workspace" (`oneTabPerWorkspace`: Off, Log only, On). When On, creating a second top-level agent in a workspace that already has a live one fails with "This workspace already has a chat tab. Start a fresh workspace with a single tab for a new task." (an `agent.create.before` hook). Default: On when the 1.x cut-over marker exists, Off on a fresh install; a saved value wins, so anyone can choose Log only instead. Log only (and On) append one JSON line per create request in a workspace with a live tab to `<state>/paseo-tabs/one-tab.log`: the request and config key names, labels and metadata seen, whether a parent was detected, and the decision. Log only refuses nothing.
- Never refused: the first agent of a workspace, subagents (a parent in the request), background agents, requests carrying `tabs/allow-extra-tab: "true"` in metadata or labels, requests with no or an unknown workspace. Archived and closed agents do not count. Any error in the guard allows the creation.
- `PASEO_TABS_ONE_TAB_DRY_RUN=1` makes On behave like Log only.

## 2.1.3

- A pick or "Mark done" also tells the other live tabs of the workspace (one line naming the item, its action and the owning tab), so whichever tab is on screen knows. Only when the workspace has more than one tab. A failed send to a sibling never blocks or unpicks the owner's message.
- The pick message now ends by asking the owner to say in its first line which tab it is.

## 2.1.2

- Fix: picking or marking done a card owned by another tab of the workspace now opens that tab, so the reply shows on screen instead of in the background.
- When more than one tab of the workspace has open items, each card shows "Tab: <title>". `pending.list` cards carry `agentTitle` (the tab title, else its short id).

## 2.1.1

- Fix: the plugin failed to load because node-only helpers sat in `shared/`, which Paseo bundles for the app. They now live in `server/`.

## 2.1.0

The Paseo plugin alone now works with any agent provider.

### Changed

- The pending tools are attached to every tab, not only Claude ones. A provider that cannot take tools goes without them and the session still opens.
- The rule is appended to every tab's system prompt by the Paseo plugin. Its text now lives in one place, `server/rules.mjs`, which the Claude Code SessionStart hook also reads (`claude/rule.md` and `claude/rule-pending.md` are gone). The hook prints nothing when the Paseo plugin already supplied the rule (`PASEO_TABS_RULE_APPENDED=1`).
- The Claude Code plugin is optional: it adds the per-message reminder and the end-of-turn check.

### Added

- The Pending panel opens by itself, once per workspace across devices, in each new workspace. Setting "Open the Pending panel in new workspaces" (`autoOpenPanel`, default on).

## 2.0.0

The Pending panel replaces the TABS.md file as the way Tabs works.

### Added

- The Pending panel: one list per workspace of what its Claude tabs are waiting on you for, as four-line cards (what, action, minutes, how long it has waited, and why). Tap a card to pick it, or "Mark done" to say you finished it. The message goes to the tab at once, steered into a running turn or interrupting a pending question.
- Search across every workspace's open items.
- Agent tools for Claude tabs: `pending_add`, `pending_update`, `pending_done`, `pending_list` and `pending_find`. Items are stored per workspace under `~/.local/state/paseo-tabs/pending/`.
- `tools/pending.ts`, a command-line helper that writes the same store, for tabs without the tools and for adding an item to another tab.
- Claude Code hooks: a reminder of the tab's open items before each message, and a Stop hook that asks a tab to reconcile its list after real work.
- Hand-off: `pending_find` finds live tabs and tabs archived in the last 30 days.
- Setting "Mode": Pending panel or TABS.md file. New installs get the Pending panel. Installs with 1.x history keep the TABS.md file until the user switches.
- Setting "Archive finished workspaces" (`autoArchive`), off by default: archives a workspace about 10 minutes after its last item closes, held back by typing, dictation, pins and schedules, and restored when a new item waits on the user.
- `rule-extra.md` in the state folder is appended to the rule each tab gets.
- `tools/pending-import.ts` imports a 1.x `TABS.md` into the store.

### Changed

- The rule names the plugin's real folder for the command-line helper.
- The Paseo CLI is found on `PATH`, then in `$(npm root -g)`, or from `PASEO_CLI_ROOT`.
- The settings screen groups the TABS.md options as legacy.
- Paseo 0.17.0 or later is required.

### Kept for 1.x installs

- TABS.md mode, with the TABS.md writer, `TABS-DONE.md`, the item clock and the folder sync, works as before.
- The cut-over marker (`~/.local/state/paseo-tabs/pending/cutover`) switches a 1.x install to the Pending panel, keeps TABS.md as a read-only view for 7 days, and turns auto-archive on unless it is saved off.
- The 1.x code is on the `v1` branch.
