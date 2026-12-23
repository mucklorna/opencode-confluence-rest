# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- TUI part: the `/confluence` slash command shows a names-only status dialog
  (connection state, value sources, instance URL, read-only flag, tool count,
  problems). The token never reaches the UI.
- GUI part (experimental): the "Confluence" side panel for OpenCode Desktop
  (contract 1.22) with the same status and a Refresh button.
- The `confluence` status RPC for clients and other plugins (`./rpc` export).

### Changed

- Internal refactor, no behavior change: the shared `idSchema` lives in
  `tools/shared.ts` instead of being redefined per tool module; env-loader
  payloads that are not plain maps degrade to `{}` instead of raising; CI
  runs one matrix job instead of a separate typecheck pass.
- Commit hygiene: a `prepare-commit-msg` hook and a `.gitmessage` template
  append the OpenCode co-author trailer and keep subjects conventional; CI
  validates pushed commit subjects; GitHub release notes are taken from the
  CHANGELOG section of the released version.

## [0.1.0] - 2026-12-23

### Added

- OpenCode plugin with 21 typed Confluence Data Center tools: search, pages,
  spaces, children, comments, attachments, labels, version history, watchers,
  and `confluence_api` for every endpoint under `/rest/api`.
- Connection values resolve from the process environment first and from the
  [opencode-env-loader](https://github.com/mucklorna/opencode-env-loader)
  `values` RPC second; a missing env-loader degrades to the environment alone.
- Write confirmations ride the session's permission system: the `confluence`
  action defaults to `ask` with the target in the prompt, `save` support for
  "Allow always", and fail-closed behaviour in non-interactive runs.
- `CONFLUENCE_READONLY=1` refuses every Confluence mutation (including the raw
  API) before any request is made.
- Security hardening ported from `pi-confluence-rest`: download links resolve
  only on the configured origin and base path, `confluence_api` accepts only
  paths under `/rest/api`, typed tools URL-encode every segment, and error
  messages never carry configuration values.
- 99 tests with 100% line coverage of the plugin sources; CI runs them with
  Bun on Linux and Windows.
- Release pipeline: release-please keeps `package.json` and this changelog in
  sync, the publish workflow signs the tarball with cosign and creates the
  GitHub Release.
