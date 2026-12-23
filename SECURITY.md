# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately at
<https://github.com/mucklorna/opencode-confluence-rest/security/advisories/new>.
Do not open a public issue for anything that looks exploitable.

## Threat model

`opencode-confluence-rest` talks to one self-hosted Confluence Data Center
instance with a Personal Access Token. The values it needs
(`CONFLUENCE_URL`, `CONFLUENCE_TOKEN`, `CONFLUENCE_READONLY`) reach it from
the process environment or from the [opencode-env-loader](https://github.com/mucklorna/opencode-env-loader)
plugin, which never writes `process.env` and gates the project `.env` through
the session's own permission rules.

### What the token can reach

| Surface | Guarantee |
|---|---|
| JSON requests (`client.json`) | the bearer token is sent only to the origin and base path derived from `CONFLUENCE_URL` |
| Multipart uploads | same origin/base-path check before `fetch` |
| Attachment downloads | `_links.download` values pass `resolveDownloadUrl`: only `http(s)` on the configured origin and under the configured base path; protocol-relative URLs, userinfo and traversal outside the base path are rejected before `fetch` |

### What the plugin treats as a boundary

- Every Confluence write and every local download asserts the `confluence`
  permission through the session's permission rules. An unmatched rule
  defaults to `ask`, so the user is prompted; in non-interactive runs the
  prompt is refused and the action fails closed. Set `"confluence": "allow"`
  in `opencode.json(c)` to skip the prompts where you trust the agent.
- `CONFLUENCE_READONLY=1` refuses every Confluence mutation (including the
  raw API) before any request is made; local downloads still work and still
  require the permission prompt.
- Typed tools build paths with `apiPath`/`restPath`/`contentPath`, encoding
  every segment and rejecting `.`/`..`.
- `confluence_api` normalizes paths through `normalizeApiPath`: only
  `/rest/api`, no absolute/protocol-relative URLs, query/hash, backslashes or
  literal/encoded traversal. Methods are normalized; GET/HEAD bodies are
  rejected.
- Uploads and updates check read-only mode before reading files or making
  requests; upload confirmation happens before reading each file.
- Error messages carry HTTP status and a short response excerpt — never
  environment values. The token is never logged.

## Verifying release artifacts

Every release ships a sigstore bundle (`*.tgz.bundle`) next to the tarball and
`SHASUMS256.txt`: one file with the signature, the signing certificate, and
the Rekor transparency-log entry.

The script below always verifies the release npm currently serves (the
latest). It needs `npm`, `gh` (authenticated), `sha256sum`, and `cosign` 3.x;
to pin an older release, replace the `VERSION` derivation with a literal.
Regex dots are written as `[.]` (not `\.`) on purpose: some shells, notably
Git Bash on Windows, mangle backslashes when passing arguments to native
executables:

```sh
REPO=mucklorna/opencode-confluence-rest
VERSION=$(npm view @mucklorna/opencode-confluence-rest version)
PKG=mucklorna-opencode-confluence-rest-$VERSION.tgz
TAG="v${VERSION//./[.]}"   # regex-safe dots for the identity check

# Download the release artifacts (tarball, signature bundle, checksums).
gh release download "v$VERSION" --repo "$REPO" \
  --pattern "$PKG" --pattern "$PKG.bundle" --pattern SHASUMS256.txt

# Checksum: the tarball must match SHASUMS256.txt.
sha256sum -c SHASUMS256.txt

# Signature: the bundle must chain to this repo's own publish workflow
# running for this exact release tag.
cosign verify-blob \
  --bundle "$PKG.bundle" \
  --certificate-identity-regexp \
    "^https://github[.]com/mucklorna/opencode-confluence-rest/[.]github/workflows/publish[.]yml@refs/tags/${TAG}\$" \
  --certificate-oidc-issuer-regexp '^https://token[.]actions[.]githubusercontent[.]com$' \
  "$PKG"
```

All three steps must pass. The identity pins the exact release tag: only the
repo's own publish workflow running for that tag can have produced the
signature. npm publishes the same tarball (trusted publishing), so both copies must match
`SHASUMS256.txt` — download the
artifacts from the GitHub release page manually if you prefer not to use
`gh`.
