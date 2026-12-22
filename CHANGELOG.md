# Changelog

## 0.1.21

- Rename threads in place from project tabs, the More list, chat titles, history and the Shared pool: double-click, press F2, or choose Rename in BB's thread menu on right-click. Enter or a click elsewhere saves and Escape cancels.
- A single click on the open chat's title now collapses it after a 0.3-second pause, so that a double click can start renaming. The rest of the header responds at once.

See the [v0.1.21 release notes](docs/releases/v0.1.21.md).

## 0.1.20

- Choose which providers appear in the quota dock under **Catalog → More settings → Providers**. The selection applies to both the compact and expanded views and is saved in this browser.
- Hide providers without reported quota windows by default. The settings list includes providers from BB’s directory and explains when limits are missing or sign-in is required. Select any of them to show a dash until data becomes available.
- Show refresh errors on the affected provider’s card and mark retained quotas as stale. Other providers continue to update normally.

See the [v0.1.20 release notes](docs/releases/v0.1.20.md).

## 0.1.19

- Pin project threads independently of the Shared pool. Pins survive synchronization and plugin restarts, keep the thread visible, prevent hiding until unpinned, and mark its indicators in blue.
- Group title-bar activity indicators by project in the same order as the project tabs, with Common threads last.
- Add the `thread_pin` RPC method and optional `pinned` tracking field. Add conversations to the Shared pool by dragging from project tabs or history.
- Show model usage through BB Harness in the provider quota dock: tokens for the last seven days when collapsed, a summary row under All, and providers with models, tokens and cost when Harness is selected. Costs calculated by Harness rather than reported by the provider are marked with ≈.
- Read usage from the Harness database on the BB server's computer, read-only and gated by its schema version; only aggregates reach the interface. A Harness failure does not affect provider quotas.
- Add the `harness_usage_v1` RPC method.

See the [v0.1.19 release notes](docs/releases/v0.1.19.md).

## 0.1.18

- Use native host application panes on BB 0.51 and newer for BBDesk columns and accordion layouts, preserving the mounted application and its input. Older BB versions retain embedded frames.
- Open application names beside BBDesk in BB's native split; the adjacent button uses the selected layout. Columns are the default for browsers without a saved preference.
- Reuse already-open applications, respect BB's eight-pane limit, and show localized notices while another application is opening or when pane controls are unavailable.
- Move application, activity and Catalog controls into BBDesk's native title bar when available, with an in-page fallback. Hide these controls while typing with the mobile keyboard open.
- Collapse an empty, unfocused composer while keeping focused editors, drafts and active voice input expanded.
- Refresh locked cross-spawn and Hono dependencies to address npm audit findings.

See the [v0.1.18 release notes](docs/releases/v0.1.18.md).

## 0.1.17

- Add `progress` and `stages` publication types: a measured bar from start to target, and a stage scale for plans of up to 20 stages that becomes a bar of completed stages from 21 on.
- Update the standard automatic-progress instructions to choose progress, stages or free-form content by the meaning of the work.
- Show model usage quota bars in neutral theme colors instead of blue.

See the [v0.1.17 release notes](docs/releases/v0.1.17.md).

## 0.1.16

- Automatically remove temporary thread progress after work ends. Keep it visible while background or queued work remains or the thread is waiting for input.
- Clean up leftover progress on startup and retain published reports under other keys.

See the [v0.1.16 release notes](docs/releases/v0.1.16.md).

## 0.1.15

- Add a shared project results panel for persistent reports, tables, diagrams, images, artifacts and interactive content published by threads and plugins.
- Add an optional server-wide setting for automatic progress updates, with editable instructions.
- Raise the minimum supported Plugin SDK to 0.6.157 for the new agent and settings APIs.

See the [v0.1.15 release notes](docs/releases/v0.1.15.md).

## 0.1.14

- Show separate quota periods with reset countdowns and compact provider indicators.
- Refresh quotas every five, three or one minute according to the highest reported usage.

See the [v0.1.14 release notes](docs/releases/v0.1.14.md).

## 0.1.13

- Fix provider quotas showing dashes on an empty cache. BBDesk discovers available providers on connected sources and requests their quotas explicitly.

See the [v0.1.13 release notes](docs/releases/v0.1.13.md).

## 0.1.12 — 2026-11-23

- Add a provider quota dock to the application panel, with summaries, per-provider details, refresh status and a browser-local visibility setting. It reads data from BB's provider usage plugin when available.
- Add an accordion layout for applications alongside chat, with a resizable divider and a browser-local choice between BB split, BBDesk columns and accordion.
- Allow explicitly hiding failed conversations, including matching background threads, until new activity needs attention. Do not mark failures as successful completions.
- Improve application column resizing, including dragging across embedded frames.

See the [v0.1.12 release notes](docs/releases/v0.1.12.md).

## 0.1.11 — 2026-11-19

- Add optional background-thread rules in Catalog → More settings. Match new threads by case-insensitive title substrings, keep their activity in indicators, and show project tabs when an error or input request needs attention. Successfully completed matches disappear automatically; original BB threads remain available.
- Keep project navigation on one measured row, with excess projects, Common threads and Shared pool in a More menu. Support keyboard navigation, thread creation and project reordering through the menu.
- Show the provider in project chat headers, along with the selected model and reasoning level when available from that chat's composer.
- Build against Plugin SDK 0.6.157. BBDesk still installs on BB with Plugin SDK 0.6.94 or newer (`engines.bbPluginSdk` is unchanged); `npm run test:sdk-floor` verifies that floor.
- The SDK is now a production dependency, as BB requires for Git installs: the server bundles the SDK's RPC contract helper.
- Remove unused code, styles, icons and translation strings.
- Internal: page synchronization runs as one ordered, tested pass instead of seven separate effects; shared helpers replace duplicated drag, resize, focus and storage code. No behavior change is intended.
- Internal: the server refreshes activity with one one-minute timer instead of a 750 ms polling loop plus refreshes triggered by snapshot reads; creation and pool requests use numeric ids instead of object tokens; tracking rows are indexed once, without merging duplicates the server cannot produce.
- Refusing to hide a working thread now shows a localized message instead of a generic error.
- Tooling: the source check discovers every file instead of a hand-kept list, CI also tests against the oldest supported Plugin SDK, and third-party notices cover the bundled Zod and Plugin SDK code.

See the [v0.1.11 release notes](docs/releases/v0.1.11.md).

## 0.1.10

- Hide BB's duplicated header and floating sidebar button in applications opened in the internal split.
- Show the application's icon to the left of its title in the BBDesk column header.

See the [v0.1.10 release notes](docs/releases/v0.1.10.md).

## 0.1.9

- Open several applications alongside chat inside BBDesk. Enable the browser-local option in Catalog → More settings. BB's native split remains the default. BBDesk restores opened app columns, their order and widths when you return.
- Resize app columns with the divider and drag their softly tinted headers to reorder them while keeping each application open.
- Keep active or failed delegated work visible. After selected delegated work finishes successfully, return to its available managing conversation. Independent forks retain their own conversation status.

See the [v0.1.9 release notes](docs/releases/v0.1.9.md).

## 0.1.8 — 2026-11-16

- Sort projects and applications alphabetically by their displayed names in Catalog settings. Sorting follows the interface language and ignores letter case, including when searching.
- Preserve the saved order of connected projects and application shortcuts in their workspace panels.
- Keep a green completion check and completion time on the selected conversation until leaving it. Background results remain green until selected and left, including in split layouts and Shared pool. A new run replaces the check with work status.

A patch update from 0.1.7. See [release notes](docs/releases/v0.1.8.md) for verification results and limits.

## 0.1.7 — 2026-11-07

- Replace separate setup forms with a searchable Catalog containing Projects and Applications tabs. Checkbox changes apply immediately and keep Catalog, the current project and native chat mounted. Connected entries are green; Common threads and Shared pool have separate checkboxes.
- Use one small settings button in the top toolbar. Reorder projects and applications in their panels; remove duplicate selected lists, navigation, label editing and Undo controls from Catalog.
- Remove the five-second Undo placeholder when hiding a conversation; tabs close immediately after a successful hide, including in More. Preserve the current conversation when a background hide completes, and retain a tab if hiding fails.
- Enforce the 50-conversation Shared pool limit before creation, preserve a blocked draft, and offer Open for results that cannot be placed after a race. Late results respect newer navigation, explicit unpinning and composer cancellation after disabling the pool or disconnecting a project.
- Return confirmed activity snapshots promptly and refresh in the background, with coalescing, retries and cancellation/revision guards. Saved configuration remains confirmed if a later activity import fails; only a complete successful pass advances the full-sync timestamp and clears its error.
- Separate configuration transformations, snapshot refresh, workspace selectors/transitions, asynchronous actions and project/pool views. Retain existing RPC schemas, compatibility operations and storage formats.
- Remove unused UI dependencies and vendored components. Keep Zod as the only production dependency and make development/test dependencies explicit. Split tests into independent backend, UI and unit groups with shared cleanup helpers and a portable runner.
- Fit mobile chat to the visible viewport while the software keyboard is open. Temporarily hide dashboard navigation and bottom thread tabs during typing, then restore them without remounting the native chat.

A patch update from 0.1.6. Source/harness and clean-build verification are separate from installed-host and mobile-device acceptance. See [release notes](docs/releases/v0.1.7.md) for verification results and limits.

## 0.1.6 — 2026-11-02

- Pin conversations from connected projects into a Shared pool with native chats side by side. Add them by drag-and-drop or pin controls in tabs, More and history without leaving the current project.
- Reorder pool tabs and columns, resize columns and remember membership, order, open view, active column and widths locally in each browser. Removing a pool column only unpins its thread.
- Create a new conversation from the pool and pin it automatically.
- Toggle Shared pool visibility in project settings without clearing saved pool conversations. The visibility preference is shared across clients.
- Connect personal conversations outside projects through Common threads, with a separate settings checkbox and navigation tab.
- Keep project navigation and the selected chat stable when a background hide request completes after navigation.
- Apply the 100-project selection limit to enabled projects while retaining disconnected project history.
- Let wrapped project tabs use the full width below the first row while keeping Common threads, Shared pool and settings at the upper right. Preserve the single scrolling row in narrow workspaces.

Existing project, launcher and language settings are preserved. See the release notes for verification results and limits.

## 0.1.5 — 2026-11-01

- Open multiple native conversations side by side by dragging a bottom tab, overflow entry or history conversation into the workspace. Alt+Enter on a tab and Open alongside in history offer keyboard alternatives.
- Resize adjacent chat columns with the pointer or arrow keys; double-click a divider to equalize their widths. Remember the layout, active column and widths locally per project. Columns scroll horizontally when the 320px minimum width requires it.
- Select an active column and replace only its conversation when switching tabs, or focus a conversation already open alongside. Closing a column leaves its thread available without hiding, archiving or stopping it.
- Reorder selected projects in settings with drag handles, keyboard controls or up/down buttons. Save the order across clients and reloads while preserving project connection history; Cancel discards draft changes.
- Show one provider icon per distinct agent provider on each project tab, with provider and conversation details in tooltips.
- Sort bottom conversation tabs by creation time, newest first, while preserving chronological neighbors and Undo placement.
- Simplify conversation headings by moving environment details into the tooltip.

Existing project, launcher and language settings are preserved. Split layouts are browser-local; project order is shared by clients of the same BB server. See the release notes for installation and verification details.

## 0.1.4 — 2026-10-30

- Add English and Russian interface languages through BB's native plugin settings. English is the default.
- Search project conversation history beyond the recent list, with incremental result display.
- Remember the selected conversation for each project within the current browser-tab session.
- Switch conversations using bottom tabs, with overflow controls and a timed Undo action after hiding a tab.
- Remember the last successfully submitted permission mode for new threads in the same browser. BB continues to enforce provider and machine restrictions.
- Improve keyboard focus, narrow-pane history, launcher behavior and reading-position restoration.
- Open local file links from embedded chat in BB's native file preview on the conversation's host, preserving line locations.

The plugin ID remains `dashboard`; existing project and application settings are preserved. This version uses experimental BB APIs; see the README for compatibility and verification limits.

## 0.1.3

Initial GitHub source baseline with the BBDesk workspace, project activity tracking, embedded native chat, configurable application launcher, MIT license and source-check CI.
