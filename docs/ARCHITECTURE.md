# Architecture

`@mucklorna/opencode-confluence-rest` is an OpenCode plugin for a self-hosted
Confluence Data Center instance. It exposes 21 tools: typed wrappers for
common operations plus `confluence_api` for any REST endpoint under
`/rest/api`.

## Layout

```text
src/
  index.ts          # OpenCode adapter: registration, permissions, env-loader values, status RPC
  rpc.ts            # The confluence RPC contract: names-only status + check for TUI/GUI/clients
  status-text.ts    # Shared renderers: the same lines for the TUI dialogs and the Desktop panel
  tui.ts            # TUI part: the /confluence slash command and status dialog
  config.ts         # env + env-loader values resolution and base-URL validation
  client.ts         # REST client: JSON, multipart upload, binary download, retries
  files.ts          # atomic local file writes
  format.ts         # pure helpers: URLs, paths, methods, versions, result formatting
  tools/
    types.ts        # ToolDeps, ToolCall, ConfluenceTool, JsonSchema
    shared.ts       # contentPath, storageBody, pagination schemas
    policy.ts       # assertWritable, confirmAction, guardedWrite
    read.ts         # search, pages, spaces, children, comments, attachments, labels, versions
    write.ts        # pages, comments, labels, watch
    attachments.ts  # upload/download
    raw.ts          # confluence_api
    index.ts        # createTools composition
gui/
  plugin.toml       # GUI manifest (Desktop contract 1.22, experimental)
  init.ts           # The Confluence side panel
  status-text.ts    # Self-contained copy of src/status-text.ts (the GUI sandbox cannot load ../src)
  tsconfig.json     # GUI typecheck config (extends the plugin's gui-experimental base)
tests/
  *.test.ts         # unit tests for config, format, files, client, tools, rpc, tui and the adapter
  helpers.ts        # fake client/deps for tool tests
```

Dependencies flow one way:

```text
index.ts -> tools/* -> client.ts/config.ts -> format.ts
```

`format.ts` has no network or filesystem I/O. `config.ts` has no HTTP.
`client.ts` knows nothing about tools, permissions or OpenCode. Tools receive
dependencies and a per-call `ToolCall`; they never import
`@opencode/plugin`, `ctx`, or the env-loader contract.

## Plugin wiring

- `defineConfluencePlugin()` returns `Plugin.define({ id: "confluence-rest" })`;
  the default export is what OpenCode loads.
- `ctx.tool.transform(editor.add(...))` registers all 21 tools with plain JSON
  Schema `input` objects. Input validation is OpenCode's job; tools still
  validate cross-field rules themselves (`id` vs `spaceKey+title`,
  non-empty labels, method/body rules).
- Every `execute` builds a fresh `ToolCall`:
  - `confirm(action)` calls `ctx.permission.assert` with the `confluence`
    action, the human-readable target as the resource, and `save` so
    "Allow always" persists the exact approval. An unmatched rule defaults to
    `ask`; a deny rule, a rejection, or a non-interactive run fails closed.
    OpenCode raises a `Tool.Error` on denial, which propagates — the adapter
    rethrows rather than turning permission outcomes into tool output.
  - `signal` is the tool call's cooperative stop signal, forwarded to `fetch`.
- Tool results render through `formatResult` into `Result.content`; thrown
  errors propagate as tool errors.

## Values and the client lifecycle

- `loadValuesSafe()` prefers the env-loader `values` RPC; any failure (plugin
  missing, RPC error, payload that is not a plain map) degrades to `{}`. The
  process environment still wins in `resolveConfig`.

## Status surface

- The server part registers the `confluence` RPC with a `status` method
  (configured flag, per-value source, resolved base URL, read-only flag,
  tool count, non-fatal problems) and a `check` method (a live
  `/rest/api/user/current` probe: reachability, the authenticated user's
  name, the user type, and a rejected-token verdict). Neither carries the
  token.
- `src/status-text.ts` is the source of truth for the wording: the TUI
  dialogs use it directly, and the Desktop panel uses its self-contained copy
  `gui/status-text.ts` (the GUI sandbox refuses to load files outside the
  `gui/` folder). `tests/status-text.test.ts` asserts that the two copies
  declare the same renderers and produce identical lines. The shared lines
  are `Connection` / `Instance` / `Read-only` / `Tools registered` /
  `Problems`, and the check view adds `Reachable` / `User` / `Token` on top.
  The GUI guards fields an older server part may omit (`problems`), because
  the two halves update independently.
- The TUI part (`src/tui.ts`) exposes `/confluence` and `/confluence-check`
  slash commands; the GUI part (`gui/`) shows the same data in a Desktop
  side panel with Refresh and Check buttons.
- `buildStatus()` recomputes on every call, so a session refresh is always
  reflected without extra wiring.
- The client is created lazily on first use and re-created after every
  `session.created` (the same cadence env-loader refreshes its values). A
  failed resolution is not cached: a missing configuration surfaces on every
  tool call until the values appear.
- `ensure()` is synchronous, so the `client.config` getter used by the write
  policy and by attachment downloads never awaits.

## Configuration

`resolveConfig(env, loaderValues)` resolves:

| Variable | Purpose |
|---|---|
| `CONFLUENCE_URL` | `http(s)` base URL; trailing slashes removed; context path allowed; no query/hash/credentials |
| `CONFLUENCE_TOKEN` | Personal Access Token |
| `CONFLUENCE_READONLY` | `1`/`true`/`yes`/`on` blocks Confluence mutations |
| `CONFLUENCE_MAX_TRANSFER_MB` | upload/download size cap in MiB (default 50; rejected if not a positive number) |

Process environment values take precedence over the env-loader map; empty env
values fall back to the loader. Errors name the missing or invalid key, never
the token value.

## Security model

- The bearer token is sent only to the origin and base path derived from
  `CONFLUENCE_URL`.
- Download links from `_links.download` pass `resolveDownloadUrl`: only
  `http(s)` on the configured origin and under the configured base path;
  protocol-relative URLs, userinfo and traversal outside the base path are
  rejected before `fetch`.
- Typed tools build paths with `apiPath`/`restPath`/`contentPath`, encoding
  every segment and rejecting `.`/`..`.
- `confluence_api` normalizes paths through `normalizeApiPath`: only
  `/rest/api`, no absolute/protocol-relative URLs, query/hash, backslashes or
  literal/encoded traversal. Methods are normalized; GET/HEAD bodies are
  rejected.
- `policy.ts` centralizes write rules:
  - `assertWritable` checks `CONFLUENCE_READONLY` before requests or file reads;
  - `confirmAction` requires the permission prompt and throws on cancel;
  - `guardedWrite` combines both and sends with the call signal.
- The client never follows redirects (`redirect: "manual"`), so a `3xx` cannot
  forward the bearer token to another host; it extracts `message` or
  `errorMessages` from JSON error bodies, and a `409` gets a concurrent-edit
  hint.
- Idempotent methods (`GET`/`HEAD`/`OPTIONS`) retry up to twice on `429`/`503`
  with `Retry-After` or capped exponential backoff; writes are sent once.
- `CONFLUENCE_MAX_TRANSFER_MB` (config `maxTransferBytes`) caps uploads and
  downloads. Uploads check `statSize` before the prompt and re-check the bytes
  after reading; downloads check `Content-Length` and count streamed bytes.
- `writeFileAtomic` writes to a sibling temp file and renames it, so a failed
  download never leaves a truncated target.
- `CONFLUENCE_READONLY=1` (also `true`/`yes`/`on`) blocks Confluence mutations
  (including raw API) but not local downloads, which still require the
  permission prompt.
- `confluence_download_attachment` writes a local path, so it asserts the
  permission too; `confluence_upload_attachment` asserts before reading the
  first file and confirms each file individually.
- Permission prompts include the target (page id/title/version, label or file
  path); headless runs refuse them, so nothing is written unattended.

## Behaviour notes

- `confluence_get_page` returns one page for both lookup modes; `spaceKey +
  title` unwraps `results[0]` and throws `Page not found` when empty.
- `confluence_list_versions` uses `/rest/experimental/content/{id}/version`;
  raw API stays under `/rest/api`.
- Empty HTTP bodies return `undefined` and render as `""`; invalid JSON is
  mapped to an error naming the method and path.
- File I/O is asynchronous; `AbortSignal` reaches `fetch` for JSON, multipart
  and binary requests.
- Attachments are read fully into memory within the transfer limit
  (`CONFLUENCE_MAX_TRANSFER_MB`, default 50 MiB) and are always written
  atomically, so no chunked upload/resume exists.

## Testing

```bash
bun install
bun run check      # bun test + tsc --noEmit
bun run test:coverage
```

Tests inject `fetch`, fake clients/deps and a fake plugin context (fake tool
editor, RPC and permission); no network is used. `bunfig.toml` fails the run
below the 99% coverage threshold, so new branches must come with tests.
CI runs the same checks on GitHub Actions (`.github/workflows/ci.yml`).
Workflow security runs alongside it: zizmor
(`.github/workflows/zizmor.yml`, SARIF in code scanning) audits the workflows
and `dependabot.yml`, and actionlint (`.github/workflows/actionlint.yml`)
lints the workflow files.
Releases run through release-please: merging its release PR dispatches
`.github/workflows/publish.yml`, which verifies the tag, publishes npm
(Trusted Publishing with an optional `NPM_TOKEN` fallback), signs the tarball
with cosign, and creates the GitHub Release.

Runtime dependencies: `@opencode/plugin` (the host contract) and
`@mucklorna/opencode-env-loader` (only the RPC contract is imported; the
values come from the separately installed env-loader plugin instance).
