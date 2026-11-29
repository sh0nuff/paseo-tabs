# Changelog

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
