# Contributing

Thanks for considering a contribution to `@mucklorna/opencode-confluence-rest`.

## Prerequisites

- [Bun](https://bun.sh) 1.4 or newer for tests.
- Node 20+ and TypeScript 5.9+ (via `bun install` in this repository) for
  typechecking.
- OpenCode 2.6+ for live verification; the matching `@opencode/plugin`
  version comes from `bun install`.
- A self-hosted Confluence Data Center instance with a Personal Access Token
  for live tests.

## Setup

```bash
git clone https://github.com/mucklorna/opencode-confluence-rest.git
cd opencode-confluence-rest
bun install
bun test
bun run typecheck
```

Commit hygiene, once per clone:

```bash
git config core.hooksPath .githooks      # appends the OpenCode co-author trailer
git config commit.template .gitmessage   # commit subject scaffold in the editor
chmod +x .githooks/prepare-commit-msg    # not needed on Windows
```

## Layout

| Path | What |
|---|---|
| `src/format.ts` | Pure helpers: URLs, paths, methods, versions, result formatting. No I/O. |
| `src/config.ts` | `CONFLUENCE_URL` / `CONFLUENCE_TOKEN` / `CONFLUENCE_READONLY` / `CONFLUENCE_MAX_TRANSFER_MB` resolution. No HTTP. |
| `src/client.ts` | REST client: JSON, multipart upload, binary download, retries, size caps. The only HTTP speaker. |
| `src/files.ts` | Atomic local writes (temp file + rename) used for downloads. |
| `src/tools/` | The 21 tool definitions: read, write, attachments, raw API, write policy. |
| `src/index.ts` | Server part: tool registration, permission-backed confirmations, env-loader values. |
| `tests/` | Bun tests: pure modules and the adapter (fake plugin context). |

Dependencies flow one way: `index.ts → tools/* → client.ts/config.ts → format.ts`.
Tool definitions never import `@opencode/plugin`; the adapter owns every
side effect and every injected dependency stays injectable for tests.

## Live verification

The repository does not track the dev-machine OpenCode config. Create a local
`opencode.jsonc` in the repository root (gitignored) pointing the plugin at
the sources:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [{ "package": "." }]
}
```

Put the connection values into the env-loader user file
(`~/.config/opencode/.env`):

```dotenv
CONFLUENCE_URL=https://confluence.example.com
CONFLUENCE_TOKEN=...
```

Then reload the location and verify access with the raw API tool:

```bash
opencode api post /api/location/reload
# in a session, ask the agent to call:
#   confluence_api { "method": "GET", "path": "/user/current" }
```

A `200` with a real `type: "account"` (not `anonymous`) means the token
works. Writes prompt through the permission system; `"confluence": "allow"`
in `opencode.json(c)` skips the prompts.

## Releases

Release PRs are maintained by
[release-please](https://github.com/googleapis/release-please-action): a
`chore` release PR keeps `package.json` and `CHANGELOG.md` in sync with
Conventional Commits — `feat` bumps the minor version, `fix` the patch.
Merging the release PR is the whole release: the workflow creates the tag and
GitHub release, then publishes and signs the npm tarball automatically. The
release body mirrors the CHANGELOG: release-please writes the released
section when it tags, and `scripts/release-notes.mjs` re-applies the same
section (plus a compare link) when the publish workflow runs.

Do not edit `CHANGELOG.md` by hand: it is generated from the commit history.
To enrich the notes of a specific release, describe the change in the commit
body or the PR description; if a merged commit needs a better subject, use
the `BEGIN_COMMIT_OVERRIDE` section in that PR's body (see the
release-please README).

## Guidelines

- Keep `src/format.ts`, `src/config.ts` and `src/tools/` free of
  `@opencode/plugin` imports; the adapter owns every side effect and every
  injected dependency stays injectable for tests.
- Error messages name keys, status codes and targets — never token or
  environment values.
- Every commit carries `Co-authored-by: opencode <noreply@opencode.ai>` as
  its last trailer — the `prepare-commit-msg` hook adds it automatically once
  `core.hooksPath` points at `.githooks`. Generated merge and revert commits
  are left without it.
- Commit messages: a Conventional Commits subject under ~72 characters, plus
  a body for anything non-obvious — what changed and why, as short bullets
  when there is more than one change. The subject lands in the generated
  CHANGELOG, so write it for users, not only for developers. CI validates
  every pushed commit subject through `scripts/check-commit.mjs`; generated
  merge, revert and dependabot subjects are exempt.
- Update `README.md`, `docs/ARCHITECTURE.md` when behavior, configuration,
  or structure change; `CHANGELOG.md` is generated — never edit it by hand.
- Run `bun run check` (or `bun run test:coverage` — the run fails below the
  99% threshold from `bunfig.toml`) before opening a PR.
