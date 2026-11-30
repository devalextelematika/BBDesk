# Project results API v1

BBDesk owns a persistent collection of project publications. Any thread can publish through agent tools or CLI. Any loaded plugin can publish through RPC. Durable results survive thread completion and plugin reload. The key `progress` is temporary for thread publications. BBDesk removes it after the thread finishes or fails, once background and queued work and pending interactions are clear. It also checks existing progress entries at startup. Nothing is published automatically from chat messages. Requires BB Plugin SDK 0.6.157 or newer within the 0.6 series.

## Agent tools

`automaticProgress` is a server-wide BBDesk boolean setting, default false. Enable it in BBDesk's More settings (or installed-plugin settings / `bb plugin config dashboard set automaticProgress true`). When enabled, the contributor uses the saved `progressInstructions` override verbatim, or the standard instruction for the interface language (English or Russian) if the setting is empty. The standard instruction includes progress for long plans. The editor can replace the entire text or clear the override via "Restore standard instructions". The setting accepts up to 32,768 characters. When disabled, the contributor returns null and manual tool availability and stored publications are unaffected. BB applies these instructions when creating or rebuilding a provider session. Settings apply to all projects on this installation.

`dashboard_publish({ key, title, content, expectedVersion? })` creates or replaces the calling thread's material in its current project. The server resolves the author from BB tool context and validates thread/project membership. It returns `{ id, key, version }`.

`dashboard_list({ offset?, limit?, id? })` lists project metadata, or reads one full publication by ID. `dashboard_remove({ key, expectedVersion? })` removes only the calling thread's publication.

Tools are selected by the plugin's agent configuration. Existing sessions may need their tool configuration refreshed or a new turn/session after installation.

```json
{
  "key": "build-status",
  "title": "Build status",
  "content": { "type": "markdown", "text": "**Passed** — all checks completed." }
}
```

## CLI

```powershell
bb dashboard results capabilities
bb dashboard results publish --file E:/work/publication.json
bb dashboard results list
bb dashboard results list --project <project-id> --offset 100
bb dashboard results get --project <project-id> --id <publication-id>
bb dashboard results remove --key build-status
```

Publishing accepts exactly one of `--file` or `--data '<publication-json>'`. For substantial content prefer `--file`. A file path must be absolute and refer to the publishing thread's machine; the server reads through `bb.sdk.files` on that environment's host. UTF-8 JSON is required. Outside a BB thread pass `--thread <thread-id>` to publish/remove. Publishing cannot redirect the invoking thread to a different project. List/get can specify a project explicitly. CLI output is JSON; command help documents options.

## Plugin RPC

Call through the publishing plugin's own `bb.sdk.plugins.callRpc`. The receiving handler uses BB's verified `experimental_caller` identity, not caller-supplied attribution. Raw client calls cannot publish as a plugin. Publications from a plugin have their own namespace and never overwrite a thread's materials.

```ts
import { z } from "zod";

const result = await bb.sdk.plugins.callRpc({
  pluginId: "dashboard",
  method: "results_v1_publish",
  input: {
    projectId,
    key: "dependency-graph",
    title: "Dependencies",
    content: { type: "mermaid", text: "graph LR; API --> Database" },
    expectedVersion: 0,
  },
  outputSchema: z.object({ id: z.string(), version: z.number() }),
});
```

| RPC | Input | Output |
| --- | --- | --- |
| `results_v1_capabilities` | `null` | Version, types and limits |
| `results_v1_publish` | `projectId`, publication fields | Full publication |
| `results_v1_list` | `projectId`, `offset?`, `limit?` | `items`, `total`, `nextOffset` |
| `results_v1_feed` | `offset?`, `limit?` | Same metadata page across all currently connected BBDesk projects |
| `results_v1_get` | `projectId`, `id` | Full publication or `null` |
| `results_v1_remove` | `projectId`, `key`, `expectedVersion?` | `{ removed }`, own plugin namespace only |
| `results_v1_dismiss` | `projectId`, `id`, `expectedVersion` | `{ removed }`, explicit user removal from the panel |

`results_v1_dismiss` is a user-management endpoint in the authenticated BB session. It intentionally allows the user to remove materials from any source. It is not a source-ownership restriction or a separate authorization boundary for other code running in the same BB account.

## Formats

| `content.type` | Fields | Rendering |
| --- | --- | --- |
| `markdown` | `text` | Native BB Markdown |
| `mermaid` | `text` | Mermaid fence through native BB Markdown; rendering follows installed BB renderers |
| `table` | `columns: string[]`, `rows: (string \| number \| boolean \| null)[][]` | Scrollable semantic table |
| `image` | `url`, `alt` | Image with open-original link |
| `artifact` | `url`, `description?` | Link to a file or large resource |
| `webview` | `html` | Self-contained HTML in an opaque-origin sandboxed iframe |
| `progress` | `start`, `current`, `target` (finite numbers, `start ≠ target`), `unit` (1–60 chars), `operation?`, `startedAt?`, `estimatedEndAt?` (ISO 8601 with offset) | Horizontal bar filled from start to target (clamped 0–100%, decreasing ranges allowed). Compact caption: value of target, unit, percent, operation and estimated finish. Details: nonzero start value, start time and the publication's update time |
| `stages` | `stages: { title, state: "done" \| "current" \| "pending" }[]`, 1–200 in plan order, at most one `current` | 1–20 stages: scale with checkmarks for done stages and a highlighted current stage. 21 or more: bar of completed stages; the current stage is counted only after it is done and its title stays in the caption, e.g. "12 of 25 complete · Reconciliation". Details list every stage and the update time |

Resource URLs must be absolute HTTP(S) URLs without embedded credentials. Upload binary and large artifacts using BB attachments first, then publish the resulting usable URL. Local machine paths are not browser resource URLs. URL accessibility still depends on the viewer's connection and authentication.

Webviews support inline JavaScript and styles. They cannot access the parent DOM/session, open popups, submit forms, load frames, fetch APIs, or load external scripts. Bundle required code into the HTML. External HTTP(S) images are allowed. There is no implicit bridge from a webview to BB mutations.

## Identity, updates and limits

The update key is `(projectId, source.kind, source.id, key)`. `key` is 1–100 ASCII letters/digits/`_`/`.`/`-`, starting with a letter or digit. Each stored record receives an immutable ID, creation time, update time and monotonically increasing version. Updates replace the entire content. Without `expectedVersion`, the last accepted write wins. Use `expectedVersion: 0` for create-only, or the last read version for optimistic concurrency; conflicts fail with `RESULTS_VERSION_CONFLICT`.

Limits: 128 KiB of UTF-8 publication JSON, 120,000 characters per text field, 200 publications per project, 100 metadata items per page, 50 table columns, 1,000 rows with matching column counts. Discover these capabilities before integrating. Unsupported formats fail validation rather than executing arbitrary content. Tool and CLI errors leave the previous confirmed publication intact.

After a successful write/removal, BBDesk emits `dashboard-results-changed` with `{ projectId }`. Consumers reload metadata and fetch the chosen materials for visible source columns. Reconnect reloads current state; events are invalidations, not the durable data store.

The shared panel fetches the chosen material of each visible or nearby source column independently; one failed source does not prevent other columns from updating. Offscreen source content is deferred until its column approaches the horizontal viewport.

Publication deletion does not delete, hide, stop or archive the source thread. Hiding a source thread does not delete its publications. A later explicit publish recreates a removed material.

## Panel behavior

One shared BBDesk panel sits below the current project's thread tabs. It combines publications from all connected projects and stays mounted when selecting another project or the shared pool. Initial height is 112 px; keyboard/pointer resizing ranges from 96 px to 25% of the workspace, preserving at least 240 px for the main work area. Short workspaces collapse automatically; collapsed height is 30 px. The header shows the selected project's name and material title, with the source and measurement time in its tooltip. A right-aligned settings icon opens an upward popover for choosing a project, source and material, expanding/collapsing the panel or removing a publication. No selectors occupy the preview itself. Escape/outside click closes the picker; expanded mode stays within the BBDesk workspace with focus containment and Escape restoration. Preferences and viewed versions are browser-local for the entire panel, independently of the active project. Mobile typing temporarily hides it. No connected publications means no panel; read failures offer a retry. Disconnecting a project excludes its materials from the feed without deleting them. Existing per-project list/get/write contracts are unchanged.

Each source `(projectId, source.kind, source.id)` now receives a horizontal column. Columns initially divide available width equally, with a 240px minimum and horizontal scrolling when needed; they never stack vertically. A source's chosen material persists independently of other sources. The popover's material selection changes only that source's column, while project/source filters narrow the set of visible columns. Clicking/focusing a column selects its material for the popover and removal action. The shared header shows the source count when multiple columns are visible; each column's own heading identifies project, thread/source and material, with update time in its tooltip. The background is slightly darker than the surrounding workspace, adapting to the current theme. Custom embedded HTML may supply its own colors.

Compact control revision: the global Results/Sources header and visible counters have been removed. A 28px vertical rail on the right holds the settings icon, leaving all height below the 4px resize handle for source columns. Column headings still identify their source and material. The settings tooltip includes unread counts. The picker opens beside the rail and remains constrained inside the workspace, including expanded and narrow layouts.

Direct view actions now live in that rail rather than in the picker. Normal: Expand/Collapse; expanded: Restore/Collapse; fully collapsed: Expand/Restore. Collapse always hides content, including from expanded mode; Restore returns to normal size. When fully collapsed, the rail runs horizontally within a single 30px row. The picker has only project/source/material selectors. A trash icon at each block's upper-right removes that displayed publication using its own ID/project/version; each remove action has independent pending state and leaves sibling publications unchanged on success or failure.
