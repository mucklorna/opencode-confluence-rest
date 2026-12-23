/**
 * Extract the CHANGELOG section of the released version into release notes.
 *
 * Usage: node scripts/release-notes.mjs [version] [outfile]
 * - version defaults to package.json's version;
 * - the notes file defaults to ./release-notes.md;
 * - appends a Full Changelog compare link when a previous tag exists
 *   (requires git history with tags; locally and on full fetches).
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2] ?? JSON.parse(readFileSync("package.json", "utf8")).version;
const changelog = readFileSync("CHANGELOG.md", "utf8");
const start = changelog.indexOf(`## [${version}]`);
let body =
  start === -1
    ? "See [CHANGELOG.md](CHANGELOG.md) for the full history."
    : (() => {
        const rest = changelog.slice(start);
        const end = rest.indexOf("\n## [", 1);
        return (end === -1 ? rest : rest.slice(0, end)).trim();
      })();

try {
  const previous = execSync(`git describe --tags --match "v*" --abbrev=0 "v${version}^"`, {
    encoding: "utf8",
  }).trim();
  const repo = process.env.GITHUB_REPOSITORY ?? "mucklorna/opencode-confluence-rest";
  body += `\n\n**Full Changelog**: https://github.com/${repo}/compare/${previous}...v${version}`;
} catch {
  // First release has no previous tag; local runs outside CI have no GITHUB_REPOSITORY.
}

const outfile = process.argv[3] ?? "release-notes.md";
writeFileSync(outfile, `${body}\n`);
console.log(`notes written for v${version} -> ${outfile}`);
