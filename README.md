# @mucklorna/opencode-confluence-rest

[![CI](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/ci.yml/badge.svg)](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![OpenCode plugin](https://img.shields.io/badge/opencode-plugin-blue)](https://opencode.ai/docs/plugins/)
[![npm version](https://img.shields.io/npm/v/@mucklorna/opencode-confluence-rest)](https://www.npmjs.com/package/@mucklorna/opencode-confluence-rest)
[![zizmor](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/zizmor.yml/badge.svg)](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/zizmor.yml)
[![actionlint](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/actionlint.yml/badge.svg)](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/actionlint.yml)
[![CodeQL](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/codeql.yml/badge.svg)](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/codeql.yml)
[![Coverage](https://img.shields.io/badge/coverage-99%25%20gate-brightgreen)](bunfig.toml)
[![Runtime: Bun >=1.4](https://img.shields.io/badge/runtime-Bun%20%3E%3D1.4-black?logo=bun&logoColor=white)](https://bun.sh)
[![npm provenance](https://img.shields.io/badge/npm-provenance-brightgreen?logo=npm)](https://www.npmjs.com/package/@mucklorna/opencode-confluence-rest)
[![TypeScript: strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](package.json)
[![Platforms](https://img.shields.io/badge/platform-Linux%20%7C%20Windows-blue)](https://github.com/mucklorna/opencode-confluence-rest/actions/workflows/ci.yml)
[![Confluence Data Center](https://img.shields.io/badge/Confluence-Data%20Center-0052CC?logo=confluence&logoColor=white)](https://www.atlassian.com/software/confluence/download)
[![Security Policy](https://img.shields.io/badge/security-policy-blue)](SECURITY.md)

An [OpenCode](https://opencode.ai) plugin for a self-hosted **Confluence Data
Center** instance: 21 typed tools for search, pages, comments, labels,
versions, watchers and attachments, plus `confluence_api` for every endpoint
under `/rest/api`.

- **Safe by default** — writes and downloads go through the session's
  permission system (`ask` unless configured otherwise), `CONFLUENCE_READONLY=1`,
  and the token is sent only to your instance origin.
- **Complete** — typed tools for common operations, raw API passthrough for
  the rest.
- **Env-loader native** — connection values come from the process environment
  or from [`opencode-env-loader`](https://github.com/mucklorna/opencode-env-loader)
  (user `.env`, extra files, approved project `.env`).
- **Tested** — 146 tests, 100% line coverage of the plugin sources.

> [!NOTE]
> Coming from the [pi](https://pi.dev) coding agent? The same extension exists
> for it as [`pi-confluence-rest`](https://github.com/mucklorna/pi-confluence-rest)
> ([npm](https://www.npmjs.com/package/pi-confluence-rest)) — same tools, same
> safety model, adapted to pi's extension API.

## Contents

- [Quick start](#quick-start)
- [Requirements](#requirements)
- [Configuration](#configuration)
- [Permissions](#permissions)
- [Tools](#tools)
- [The `/confluence` dialog](#the-confluence-dialog)
- [Safety](#safety)
- [Known limitations](#known-limitations)
- [Develop](#develop)

## Quick start

### 1. Set the connection values

The recommended way is
[`opencode-env-loader`](https://github.com/mucklorna/opencode-env-loader):

```sh
opencode plugin add @mucklorna/opencode-env-loader
```

```dotenv
# ~/.config/opencode/.env
CONFLUENCE_URL=https://confluence.example.com
CONFLUENCE_TOKEN=your-personal-access-token
# CONFLUENCE_READONLY=1   # optional: disable every Confluence write
# CONFLUENCE_MAX_TRANSFER_MB=50   # optional: upload/download cap in MiB
```

Plain environment variables work too and always win over the loader.

### 2. Install the plugin

```sh
opencode plugin add @mucklorna/opencode-confluence-rest
```

Or per project, in `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@mucklorna/opencode-confluence-rest"]
}
```

### 3. Verify access

Ask the agent in a session to call the raw API tool with this input:

```json
{ "method": "GET", "path": "/user/current" }
```

A `200` with a real user object (Confluence 7.20+ returns `type: "known"`
for an authenticated user; older instances answer `type: "account"`) means
the token works. `type: "anonymous"` means the token was rejected but the
endpoint allows anonymous reads — check `CONFLUENCE_TOKEN`.

## Requirements

- OpenCode 2.6 or newer.
- A self-hosted Confluence Data Center with REST API access and a Personal
  Access Token. **Confluence Cloud is not supported** (different API and auth).

## Configuration

| Variable | Meaning |
|---|---|
| `CONFLUENCE_URL` | instance base, no trailing slash (e.g. `https://confluence.example.com`; a context path such as `/confluence` is supported) |
| `CONFLUENCE_TOKEN` | a Personal Access Token |
| `CONFLUENCE_READONLY` | `1`, `true`, `yes` or `on` disables every Confluence write |
| `CONFLUENCE_MAX_TRANSFER_MB` | upload/download size cap in MiB (default `50`) |

Process environment values take precedence over opencode-env-loader values;
empty env values fall back to the loader. When the env-loader plugin is not
installed, the plugin works with the process environment alone.

## Permissions

Every Confluence write (pages, comments, labels, watch, raw API) and every
attachment download asserts the `confluence` permission:

```jsonc
{
  "permissions": [
    { "action": "confluence", "resource": "*", "effect": "ask" }
  ]
}
```

- **`ask` (default)** — the user confirms each target; the prompt names what
  will happen (`Create page "T" in space DOC`, `Delete page 12 (move to
  trash)`). "Allow always" saves the approval for that exact target.
- **`allow`** — runs without prompts (automation, trusted agents).
- **`deny`** — blocks the call; resource patterns can deny selectively, e.g.
  `"resource": "Delete page *"`.

In non-interactive runs an unanswered `ask` fails closed, so nothing is
written unattended. `CONFLUENCE_READONLY=1` blocks Confluence mutations
(including `confluence_api`) independently of permissions; local downloads
still work and still prompt.

## Tools

**Read**

| Tool | Purpose |
|---|---|
| `confluence_search` | CQL search |
| `confluence_get_page` | page by id, or spaceKey + title (returns one page with body + version; throws if not found) |
| `confluence_list_spaces` | list spaces |
| `confluence_list_children` | child pages |
| `confluence_list_comments` | comments on a page |
| `confluence_list_attachments` | attachments on a page |
| `confluence_list_labels` | labels on a page |
| `confluence_list_versions` | page version history (experimental REST API) |

**Write**

| Tool | Purpose |
|---|---|
| `confluence_create_page` | create a page (storage-format body) |
| `confluence_update_page` | replace a page's body (version incremented) |
| `confluence_revert_page` | restore an older version as a new version |
| `confluence_delete_page` | move a page to the trash |
| `confluence_add_comment` / `confluence_update_comment` / `confluence_delete_comment` | comments |
| `confluence_add_label` / `confluence_remove_label` | labels |
| `confluence_watch` | read or change whether you watch a page |

**Attachments**

| Tool | Purpose |
|---|---|
| `confluence_upload_attachment` | upload one or more local files; a name clash becomes a new version |
| `confluence_download_attachment` | download an attachment to a local file |

**Full coverage**

| Tool | Purpose |
|---|---|
| `confluence_api` | call any `/rest/api` endpoint: `{ method, path, query?, body? }` |

Page bodies use Confluence **storage format** (XHTML), not Markdown.

## The `/confluence` dialog

In the TUI, `/confluence` (also in the palette) opens a names-only status
dialog:

```text
Connection: configured (environment + env-loader)
Instance: https://confluence.example.com
Read-only: no
Tools registered: 21
Problems: none
```

`/confluence-check` runs the same check the agent's tools would: it calls
`/rest/api/user/current` and shows whether the instance is reachable and the
token is accepted, with the authenticated user's name — still without the
token itself:

```text
Instance: https://confluence.example.com
Reachable: yes (HTTP 200)
User: abcuser
Token: accepted (type: known)
Read-only: no
```

When nothing is configured, the check view explains it instead of probing:
`Check skipped: nothing to check`.

The dialogs show where the connection values came from (environment,
env-loader, or both), the resolved instance URL, the read-only flag, and any
configuration problems. **OpenCode Desktop (experimental)**: the "Confluence"
panel shows the same lines — `Connection`, `Instance`, `Read-only`,
`Tools registered`, `Problems` — plus the same live check behind a Check
button next to Refresh (default shortcut `mod+alt+c`); enable it in
Settings → Extensions → Plugins.

## Context cost

OpenCode 2 exposes plugin tools through Code Mode: the model sees the tool
catalog (name and one-line description) and loads full input schemas only when
it needs them. There is no separate tool-search plugin code here — the host
already does that, so the 21 tools do not inflate every request with their
full schemas. If a particular workflow needs one tool available without the
catalog round-trip, pin it via `options.codemode.pinned` in `src/index.ts` at
the cost of extra tokens on every step.

## Safety

- Every Confluence write and every local download goes through the session's
  permission rules; the default effect for an unmatched rule is `ask`, and
  headless runs refuse the prompt.
- Downloads write to a local path, so they also require the prompt (even in
  read-only mode).
- `CONFLUENCE_READONLY=1` blocks Confluence writes, including `confluence_api`,
  but does not block local downloads.
- The token is sent only to the origin and base path from `CONFLUENCE_URL`.
  Download links from Confluence are validated against the same origin and
  base path before `fetch`.
- `confluence_api` rejects absolute/protocol-relative URLs, query/hash in
  paths, trailing traversal and paths outside `/rest/api`; it also rejects
  bodies on GET/HEAD and invalid methods.
- Content ids and labels are URL-encoded in typed tool paths.
- Uploads and updates check read-only mode before reading files or making
  requests; upload confirmation happens before reading each file. Uploads and
  downloads larger than `CONFLUENCE_MAX_TRANSFER_MB` are refused; downloads
  check `Content-Length` first and enforce the cap while streaming. Downloads
  are written through a sibling temporary file and renamed, so a failed write
  never truncates the target.
- Redirects are never followed: a `3xx` answers with an error naming the
  configured base URL instead of forwarding the bearer token.
- The token is never logged; error messages carry no environment values. JSON
  error bodies from Confluence are reduced to their `message` or
  `errorMessages`; a `409` carries a hint that the page changed concurrently.

## Known limitations

- **Real-time** — presence, websockets, notifications.
- **Templates** — `/rest/api/template` returns 404 on some target instances.
- **Moving pages** — no move endpoint (`/move` and `/experimental/.../move`
  return 404).
- **Who watches a page** — only whether *you* watch it.
- **Attachments** upload fully into memory within the configured limit
  (`CONFLUENCE_MAX_TRANSFER_MB`, default 50); no chunked/resumable upload.
- **Confluence Cloud** is not supported (different API and auth).
- **Auth** is a static PAT; no OAuth or refresh. A bad or expired token can
  read as **anonymous** on endpoints that allow anonymous access —
  `/user/current` answers HTTP 200 with `type: "anonymous"` (and no
  `username`) — so check that
  field when a read looks wrong.
- **Authoring**: the model writes storage format itself; complex macros may
  not render.

## Develop

```bash
bun install
bun run check      # bun test + tsc --noEmit (src) + tsc --noEmit -p gui
bun run test:coverage
```

| Path | What |
|---|---|
| `src/format.ts` | Pure helpers (no I/O) |
| `src/config.ts` | Environment and env-loader value resolution |
| `src/client.ts` | REST client: the only HTTP speaker |
| `src/files.ts` | Atomic local writes (temp file + rename) for downloads |
| `src/tools/` | The 21 tool definitions and the write policy |
| `src/index.ts` | Server part: registration, permissions, values, status RPC |
| `src/rpc.ts` | The `confluence` RPC contract shared with clients |
| `src/tui.ts` | TUI part: the `/confluence` status command |
| `src/status-text.ts` | Shared renderers for the TUI dialogs; `gui/status-text.ts` is its self-contained GUI copy (parity is asserted by a test) |
| `gui/` | GUI part (OpenCode Desktop, experimental contract 1.22): `plugin.toml`, `init.ts`, `status-text.ts`, `tsconfig.json` |
| `tests/` | Bun tests for every module |

CI runs the same checks on GitHub Actions with Bun (`.github/workflows/ci.yml`).
Workflow security is covered by zizmor (`.github/workflows/zizmor.yml`, SARIF in
code scanning) and actionlint (`.github/workflows/actionlint.yml`).
Releases run through [release-please](https://github.com/googleapis/release-please-action):
merging its release PR tags the version and dispatches the publish workflow,
which verifies the tag, publishes the npm package (Trusted Publishing with an
optional `NPM_TOKEN` fallback), signs the tarball with cosign, and creates the
GitHub Release. Pushing a `v*` tag triggers the same pipeline. See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map and security
model.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, checks and commit
conventions. By participating you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately per
[SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).
