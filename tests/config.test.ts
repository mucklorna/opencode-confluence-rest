import { describe, expect, test } from "bun:test";
import { resolveConfig } from "../src/config.ts";

describe("resolveConfig", () => {
  test("reads base, token and read-only from the environment", () => {
    const cfg = resolveConfig(
      { CONFLUENCE_URL: "https://x.test///", CONFLUENCE_TOKEN: "tok", CONFLUENCE_READONLY: "1" },
    );
    expect(cfg).toEqual({ baseUrl: "https://x.test", token: "tok", readOnly: true });
  });

  test("falls back to env-loader values for url, token and readOnly", () => {
    const cfg = resolveConfig(
      {},
      { CONFLUENCE_URL: "https://from-loader", CONFLUENCE_TOKEN: "tok2", CONFLUENCE_READONLY: "1" },
    );
    expect(cfg).toEqual({ baseUrl: "https://from-loader", token: "tok2", readOnly: true });
  });

  test("env overrides loader values, empty env values fall back", () => {
    const cfg = resolveConfig(
      { CONFLUENCE_URL: "", CONFLUENCE_TOKEN: "env-tok", CONFLUENCE_READONLY: "0" },
      { CONFLUENCE_URL: "https://loader.test", CONFLUENCE_TOKEN: "loader-tok", CONFLUENCE_READONLY: "1" },
    );
    expect(cfg).toEqual({ baseUrl: "https://loader.test", token: "env-tok", readOnly: false });
  });

  test("normalizes a base URL that includes a context path", () => {
    const cfg = resolveConfig({ CONFLUENCE_URL: "https://x.test/confluence/", CONFLUENCE_TOKEN: "tok" });
    expect(cfg.baseUrl).toBe("https://x.test/confluence");
  });

  test("throws for missing keys without leaking values", () => {
    expect(() => resolveConfig({ CONFLUENCE_URL: "https://x.test" })).toThrow(/CONFLUENCE_TOKEN/);
    expect(() => resolveConfig({ CONFLUENCE_TOKEN: "tok" })).toThrow(/CONFLUENCE_URL/);
  });

  test("rejects invalid base URLs and never prints the token", () => {
    const urls = [
      "not a url",
      "ftp://x.test",
      "https://x.test/?a=1",
      "https://x.test/#h",
      "https://u:p@x.test",
    ];
    for (const url of urls) {
      let message = "";
      try {
        resolveConfig({ CONFLUENCE_URL: url, CONFLUENCE_TOKEN: "secret" });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/CONFLUENCE_URL/);
      expect(message).not.toContain("secret");
    }
  });
});
