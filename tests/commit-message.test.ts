import { describe, expect, test } from "bun:test";
import { validateSubject } from "../scripts/check-commit.mjs";

describe("validateSubject", () => {
  test("accepts conventional, human-readable subjects", () => {
    expect(validateSubject("feat: add a Confluence search tool")).toBeNull();
    expect(validateSubject("fix(tools): encode label paths")).toBeNull();
    expect(validateSubject("feat!: rework the permission model")).toBeNull();
    expect(validateSubject("chore(main): release 0.1.0")).toBeNull();
  });

  test("passes generated merge and revert subjects through", () => {
    expect(validateSubject("Merge pull request #1 from mucklorna/dev")).toBeNull();
    expect(validateSubject('Revert "feat: add a Confluence search tool"')).toBeNull();
  });

  test("passes dependabot subjects through regardless of length", () => {
    expect(
      validateSubject("build(deps-dev): bump the development-dependencies group across 1 directory with 2 updates"),
    ).toBeNull();
    expect(validateSubject("build(deps): bump @opencode/plugin from 2.6.7 to 2.7.0")).toBeNull();
  });

  test("rejects missing type prefixes and empty subjects", () => {
    expect(validateSubject("updated the tools")).toContain("type prefix");
    expect(validateSubject("")).toContain("empty");
    expect(validateSubject("   ")).toContain("empty");
  });

  test("rejects overlong subjects and trailing periods", () => {
    const long = `feat: ${"x".repeat(80)}`;
    expect(validateSubject(long)).toContain("72");
    expect(validateSubject("feat: add the tool.")).toContain("period");
  });
});
