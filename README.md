# paseo-tabs

paseo-tabs adds a Pending panel to [Paseo](https://paseo.sh): one list per workspace of everything its agent tabs are waiting on you for. Each tab keeps its own items current with a few agent tools, so you can see what needs you without scrolling back through every chat, pick the next item with one tap, and tell a tab an item is done.

<img src="assets/panel.png" width="560" alt="The Pending panel">

Each card in the panel shows four lines:

- what the item is, in bold
- the action, what you do
- about how many minutes your part takes
- how long it has waited ("Waiting since today", "Waiting 3 days"), and why it matters when the tab gave a reason

Tap a card to pick it: the tab gets a message starting `Picked from the panel:` and starts on it with you. "Mark done" under a card tells the tab you finished it; the tab checks what it can and closes the item. A search box under the cards finds open items in every workspace and opens the workspace you tap. Each workspace's row in Paseo's sidebar also gets a line with its most urgent tab and the first item waiting on you.

The repository holds two plugins. The Paseo plugin is all you need, and works with any agent provider (Claude Code, Codex, OpenCode and the rest): it gives every tab the pending tools and the rule, and shows the panel and the sidebar line. The Claude Code plugin is optional extras for Claude Code tabs: a reminder of the tab's open items before each message (invisible context), and a silent end-of-turn hook that schedules the archive.

## Install

You need Paseo 0.17.0 or later for both the daemon and the app, and plugins turned on under Settings, Plugins. Tabs can use any agent provider. The command-line helper the tabs fall back to needs Node 22.18 or later.

Install the Paseo plugin from a shell on the machine that runs the Paseo daemon:

```
paseo plugin install github:sh0nuff/paseo-tabs
```

That is enough. Optionally, for the extras on Claude Code tabs, install the Claude Code plugin, inside Claude Code on the same machine:

```
/plugin marketplace add sh0nuff/paseo-tabs
/plugin install paseo-tabs@paseo-tabs
```

New tabs get the rule as they start, through the system prompt. A tab that is already open gets it when it next opens. The Pending panel opens by itself, once, in each new workspace (turn that off with "Open the Pending panel in new workspaces" in Settings). Open it any time with Ctrl+K (Cmd+K on macOS) and "Open Pending".

A provider that cannot take agent tools still gets the rule and can use the command-line helper the rule names.

## Remove

```
paseo plugin remove paseo-tabs
```

```
/plugin uninstall paseo-tabs@paseo-tabs
/plugin marketplace remove paseo-tabs
```

The store stays in `~/.local/state/paseo-tabs/` (or `$XDG_STATE_HOME/paseo-tabs/`). Delete that folder if you don't want it.

## How tabs use it

Every tab, whatever its provider, gets five tools:

| Tool | What it does |
|---|---|
| `pending_add` | Adds an item. `kind` is `waiting` (something you do or decide) or `next` (the tab's own next step). `what`, `action`, `minutes` and `why` are all required. |
| `pending_update` | Changes fields of one of the tab's items, by letter. |
| `pending_done` | Closes one of the tab's items as `done` or `dropped`, with an optional note. |
| `pending_list` | Lists the tab's open items. |
| `pending_find` | Finds other tabs to hand work to, live ones and ones whose workspace was archived in the last 30 days, by words from the workspace or tab name or an ID prefix. |

The rule each tab gets (its text is in [server/rules.mjs](server/rules.mjs)) asks it to say every ask in full in the chat and add it to the panel at once, close items the moment there is evidence they are done, and never add an item it can check itself. On Claude Code tabs with the optional Claude Code plugin, two hooks back this up: before each of your messages the tab sees its open items and is asked to reconcile them, and a tab that did real work in a turn without touching its list is stopped once and asked to reconcile before it finishes.

Messages from the panel:

- `Picked from the panel: <what>. Action: ... About N min. Why: ... (item x)` means you chose that item. The tab restates it and starts on it.
- `Done from the panel: <what>. The user says this is finished. (item x)` means you did it. The tab checks what it cheaply can, closes the item, and offers the remaining ones.

A pick or Mark done is sent at once. A running tab gets it steered into its turn, and a tab stopped on a question is interrupted, since the pick supersedes the question.

**Handing work to another tab.** A tab finds the other tab with `pending_find`, then messages it with Paseo's `send_agent_prompt`. When the work waits on you, it adds a `waiting` item for that tab with the command-line helper, `node <plugin folder>/tools/pending.ts add --agent <id> --json '{...}'`, so the item shows in that tab's workspace.

The rule also asks each tab to name itself for its task, and the first tab in a workspace to name the workspace for its topic, when Paseo's tools are available inside agents (`daemon.mcp.injectIntoAgents`).

To add your own lines to the rule, put them in `~/.local/state/paseo-tabs/rule-extra.md`. They are appended to the rule each tab gets.

## Settings

<img src="assets/settings.png" width="560" alt="The Tabs settings page">

Find these in Paseo under Settings, Plugins, Tabs.

| Setting | What it changes | Default |
|---|---|---|
| Mode | Pending panel, or the 1.x TABS.md file (legacy) | Pending panel for a new install; TABS.md file for an install upgraded from 1.x, until you switch or migrate |
| Archive finished workspaces | When every item in a workspace is closed, the tab ends its reply with "Nothing further waiting on you." and the workspace is archived about 10 minutes later. A new item waiting on you brings it back | Off (on for installs migrated from 1.x with the cut-over marker, until you turn it off) |
| Where the Pending panel opens | "Narrow column on the right" opens the automatically opened panel as a quarter-width column beside the chat, in a workspace with a single pane; in a new workspace it waits up to 15 seconds for the chat tab to exist, and how each open ended is logged in `<state>/paseo-tabs/auto-open.log` (last 200 lines); the panel opens without taking the focus, so the chat you make next opens on the left. "Paseo's default placement" opens it as another tab. Needs Paseo with pull request #11328 | Narrow column on the right |
| Open the Pending panel in new workspaces | Opens the panel once in each workspace created in the last 10 minutes, on any device. Pending panel mode only | On |
| Status dots | The coloured dot on each workspace's sidebar line | On |
| Shorten long names | Shortened display names; the names in Paseo stay as they are | On |
| Longest name | How many characters a shortened name keeps, 25 to 80 | 40 |
| Overdue after | How long an item may wait on you, unchanged, before its tab's dot turns red | 1 week |
| Palette | The dot colours: Standard, Catppuccin, Gruvbox or Nord | Standard |
| Workspace order, Remove finished items | TABS.md file mode only | Newest first, On |
| One chat tab per workspace | Off, Log only or On. On refuses to start a second chat tab in a workspace that already has a live one: "This workspace already has a chat tab. Start a fresh workspace with a single tab for a new task." Never applies to the first tab of a workspace, archived or closed tabs, or a request with `tabs/allow-extra-tab: "true"` in its metadata; an error in the guard allows the creation. Paseo does not tell the plugin whether a new tab is a subagent, so tabs started by an agent or a schedule in an occupied workspace are refused too (start them in their own workspace). Log only refuses nothing and appends one JSON line per create request in a workspace with a live tab to `one-tab.log` in the plugin's state folder (request and config key names, labels, metadata, parent detected, decision). `PASEO_TABS_ONE_TAB_DRY_RUN=1` makes On behave like Log only | Off (On for installs migrated from 1.x with the cut-over marker). Choose Log only to watch what it would refuse without blocking anything |

**Auto-archive in detail.** With it on, a workspace is archived only when every pending item in it is closed and nothing has moved for 10 minutes: no message, no item change, no typing in a message box in the last 3 minutes and no voice dictation in the last 5. Pinned workspaces, and ones a schedule or heartbeat targets, are never archived. The tab's Stop hook never blocks or prints: when the reply ends with the closing line it schedules the archive (with `systemd-run --user` where it exists, else a background timer); a sweep in the daemon every 5 minutes covers tabs whose hook never loaded. A new `waiting` item for a tab whose workspace was archived restores the workspace; a plain message runs the tab but leaves the workspace archived. With it off, none of this runs and the rule just asks the tab to end with "Nothing further waiting on you."

## Migrating from 1.x (TABS.md)

1.x kept each tab's items in a `TABS.md` file at the top of the repository. 2.0 keeps them in a store, one JSON file per workspace under `~/.local/state/paseo-tabs/pending/`. An upgraded 1.x install keeps working as before: it stays in TABS.md mode until you switch.

To move your open items into the panel:

1. Import each `TABS.md` into the store. Run it first without `--write` to see what it would import, one line per workspace:

   ```
   node <plugin folder>/tools/pending-import.ts /path/to/repo/TABS.md
   node <plugin folder>/tools/pending-import.ts /path/to/repo/TABS.md --write
   ```

   Items keep their letters. Running it twice adds nothing.
2. Switch Mode to Pending panel in the settings, or create the cut-over marker. The marker keeps the Pending panel on for good and turns auto-archive on unless you turn it off:

   ```
   touch ~/.local/state/paseo-tabs/pending/cutover
   ```

With the marker, `TABS.md` is kept as a read-only view of the store for 7 days, for anything that still reads it, and then left alone. The 1.x code is kept on the `v1` branch.

## Requirements and limits

**Needs Paseo with pull request #11328 (released after 0.18.2)** for two features: the narrow right column for the Pending panel, and telling only the chat you are looking at when a card owned by another tab is picked or marked done (no message at all when the focused tab is the owner, and no jump to a tab that is already in front). On older Paseo releases the plugin detects that the layout API is missing and behaves as in 2.2: the panel opens as a normal tab and every other live tab is told. Phones have no splits, so the panel opens as a tab there. "Focused" means the chat you are looking at: the focused chat tab, or, when the Pending panel has the focus, the one chat showing in the visible panes. With no chat or several chats showing, the other tabs are told as before.

- Paseo 0.17.0 or later, daemon and app. The panel and the agent tools need it.
- Every provider gets the pending tools and the rule, attached by the Paseo plugin through Paseo's hooks. A provider that cannot take tools still gets the rule and can use the command-line helper. The per-message reminder and the silent end-of-turn hook are Claude Code extras; archiving is done by the Paseo plugin's own sweep for every provider.
- Verified end to end with Claude tabs and with a Codex (ChatGPT) tab: the rule arrived once, and the tab used `pending_list` and `pending_add` and its item showed up in the store. Codex in its default permission mode asks you to approve each `pending_*` tool call ("Allow the paseo MCP server to run tool ..."), so for Codex tabs allow the paseo server's tools in Codex's settings or use a more permissive mode. Other providers receive the same tools and rule through Paseo's hooks but have had less testing, so report problems.
- On Paseo releases without pull request #11328 the plugin cannot open the panel beside a chat or split the view for you. Open it from the Command Center.
- Typing is detected from Paseo's message boxes. On a phone, it is seen only while a workspace's row is on screen in the sidebar, or while the message box is open.
- Voice dictation is detected from the daemon's log, for all workspaces at once, so dictating anywhere holds every auto-archive back for 5 minutes.
- The store is local to the machine that runs the daemon. The plugin sends nothing over the network.
- Tested on Linux.

## What it reads and writes

- Paseo's agent and workspace records in the daemon's home folder (`~/.paseo`, or `$PASEO_HOME`), and the plugin's saved settings there.
- Its own state under `~/.local/state/paseo-tabs/` (or `$XDG_STATE_HOME/paseo-tabs/`): the store in `pending/`, typing activity in `activity.json`, archived tabs (kept 30 days) in `archived-tabs.json`, and per-tab markers in `auto-archive/`.
- In TABS.md mode only, `TABS.md` and `TABS-DONE.md` at the top of each git repository with an open Claude tab, kept out of git through `.git/info/exclude`, and an item clock in the state folder.
- With auto-archive on, it runs `paseo workspace archive` and `paseo agent inspect`, and restores workspaces through the client library that ships with Paseo's CLI. It finds the CLI on `PATH`, else in `$(npm root -g)/@getpaseo/cli`; set `PASEO_CLI_ROOT` to that folder if it lives elsewhere.

## Development

```
npm install
npm test
npm run typecheck
```

Tests use Node's built-in runner and need Node 22.18 or later. Every test works in temporary folders. `node tools/pending.ts sweep --dry-run` prints what the daemon's sweep would archive, and archives nothing. The pictures are drawn from the HTML in `assets/src/` with made-up tabs; `assets/src/render.sh` redraws them.

## License

MIT
