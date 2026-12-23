import { describe, expect, test } from "bun:test";
import { Confluence } from "../src/rpc.ts";
import { formatCheck, formatStatus } from "../src/status-text.ts";
import type { ConfluenceCheck, ConfluenceStatus } from "../src/rpc.ts";

describe("rpc contract", () => {
  test("defines the confluence rpc with status and check methods", () => {
    expect(Confluence.id).toBe("confluence");
    expect(Object.keys(Confluence.methods).sort()).toEqual(["check", "status"]);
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

describe("formatCheck", () => {
  const status: ConfluenceStatus = {
    configured: true,
    source: "env",
    baseUrl: "https://x.test",
    readOnly: false,
    tools: 21,
    problems: [],
  };

  test("renders a successful check with the user name", () => {
    const check: ConfluenceCheck = { ok: true, username: "akonovalov", userType: "known", httpStatus: 200 };
    const text = formatCheck(check, status);
    expect(text).toContain("Instance: https://x.test");
    expect(text).toContain("Reachable: yes (HTTP 200)");
    expect(text).toContain("User: akonovalov");
    expect(text).toContain("Token: accepted (type: known)");
  });

  test("renders a rejected token without leaking the value", () => {
    const check: ConfluenceCheck = {
      ok: false,
      userType: "anonymous",
      httpStatus: 200,
      error: "the token was rejected (anonymous)",
    };
    const text = formatCheck(check, status);
    expect(text).toContain("Reachable: no (HTTP 200)");
    expect(text).toContain("the token was rejected (anonymous)");
    expect(text).not.toContain("Bearer");
  });

  test("renders a network failure", () => {
    const text = formatCheck({ ok: false, error: "fetch failed" }, status);
    expect(text).toContain("Reachable: no");
    expect(text).toContain("Error: fetch failed");
  });

  test("explains when nothing is configured", () => {
    const unconfigured: ConfluenceStatus = { ...status, configured: false, baseUrl: undefined };
    const text = formatCheck({ ok: false, error: "never ran" }, unconfigured);
    expect(text).toContain("nothing to check");
    expect(text).not.toContain("Instance:");
  });
});
