import { describe, expect, test } from "bun:test";
import { Confluence } from "../src/rpc.ts";
import { formatStatus } from "../src/tui.ts";
import type { ConfluenceStatus } from "../src/rpc.ts";

describe("rpc contract", () => {
  test("defines the confluence rpc with a status method", () => {
    expect(Confluence.id).toBe("confluence");
    expect(Object.keys(Confluence.methods)).toEqual(["status"]);
    expect(Object.keys(Confluence.events)).toEqual([]);
  });
});

describe("formatStatus", () => {
  const base: ConfluenceStatus = {
    configured: true,
    source: "env",
    baseUrl: "https://x.test",
    readOnly: false,
    tools: 21,
    problems: [],
  };

  test("renders a configured instance without the token", () => {
    const text = formatStatus(base);
    expect(text).toContain("Connection: configured (environment)");
    expect(text).toContain("Instance: https://x.test");
    expect(text).toContain("Read-only: no");
    expect(text).toContain("Tools registered: 21");
    expect(text).toContain("Problems: none");
    expect(text).not.toContain("token");
  });

  test("renders loader and mixed sources, read-only mode and problems", () => {
    const text = formatStatus({
      ...base,
      source: "mixed",
      readOnly: true,
      problems: ["CONFLUENCE_URL is invalid (must be an http(s) URL without credentials, query or hash)"],
    });
    expect(text).toContain("environment + env-loader");
    expect(text).toContain("Read-only: yes (CONFLUENCE_READONLY=1)");
    expect(text).toContain("Problems: CONFLUENCE_URL is invalid");
  });

  test("renders a missing configuration", () => {
    const text = formatStatus({
      configured: false,
      source: "missing",
      readOnly: false,
      tools: 21,
      problems: ["CONFLUENCE_URL is not set (env or opencode-env-loader)"],
    });
    expect(text).toContain("Connection: not configured (not set)");
    expect(text).not.toContain("Instance:");
    expect(text).toContain("Problems: CONFLUENCE_URL is not set");
  });
});
