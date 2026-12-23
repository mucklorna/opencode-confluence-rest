---
name: Bug report
about: Something does not work as documented
labels: bug
---

## What happened

A clear description of the problem.

## What you expected

The behavior you expected instead.

## Environment

- OpenCode version (`opencode --version`):
- OS:
- Plugin version (npm tag, git ref, or local path):
- `CONFLUENCE_URL` value:
- Relevant permission settings (`"confluence"`, …):

## Reproduction

Minimal steps or the tool call involved. Do **not** paste the
`CONFLUENCE_TOKEN` value — the plugin never needs it to diagnose; error
messages already name keys, never values.

## Diagnostics

- Did the failing call involve a write or a download? Was a permission prompt shown?
- Did `/env` (opencode-env-loader) list `CONFLUENCE_URL` / `CONFLUENCE_TOKEN`?
