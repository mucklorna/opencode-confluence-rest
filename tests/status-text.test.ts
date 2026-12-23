import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as serverText from "../src/status-text.ts";
import * as guiText from "../gui/status-text.ts";

const repoRoot = join(import.meta.dir, "..");

/**
 * Extract the exported renderer functions so the two copies (server and gui)
 * can be compared despite their different headers, imports, local type
 * declarations, and the TUI-only formatters the gui copy does not need.
 */
function exportedRenderers(source: string): string {
  return source
    .split(/\r?\n/)
    .filter((line) => /^export function (connectionLine|statusLines|checkLines)/.test(line))
    .sort()
    .join("\n");
}

describe("status-text copies", () => {
  test("the gui copy declares the same renderers as the server copy", () => {
    const server = readFileSync(join(repoRoot, "src", "status-text.ts"), "utf8");
    const gui = readFileSync(join(repoRoot, "gui", "status-text.ts"), "utf8");
    expect(exportedRenderers(gui)).toBe(exportedRenderers(server));
  });

  test("both copies render the same lines", () => {
    const status = {
      configured: true,
      source: "mixed" as const,
      baseUrl: "https://x.test",
      readOnly: false,
      tools: 21,
      problems: [] as string[],
    };
    expect(guiText.statusLines(status)).toEqual(serverText.statusLines(status));
    const check = { ok: true, username: "abcuser", userType: "known", httpStatus: 200 };
    expect(guiText.checkLines(check, status)).toEqual(serverText.checkLines(check, status));
    expect(guiText.checkLines({ ok: false, error: "fetch failed" }, status)).toEqual(
      serverText.checkLines({ ok: false, error: "fetch failed" }, status),
    );
  });
});
