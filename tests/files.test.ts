import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileAtomic } from "../src/files.ts";

describe("writeFileAtomic", () => {
  test("writes the bytes and leaves no temporary files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "opencode-confluence-files-"));
    try {
      const target = join(dir, "out.bin");
      await writeFileAtomic(target, new Uint8Array([1, 2, 3]));
      expect([...(await readFile(target))]).toEqual([1, 2, 3]);
      expect(await readdir(dir)).toEqual(["out.bin"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("keeps the original target and cleans up when the rename fails", async () => {
    const dir = await mkdtemp(join(tmpdir(), "opencode-confluence-files-"));
    try {
      const asDir = join(dir, "folder");
      await mkdir(asDir);
      // Writing through a temp file next to a directory target succeeds, but
      // renaming the file over the directory fails; the temp file is removed.
      await expect(writeFileAtomic(asDir, new Uint8Array([2]))).rejects.toThrow();
      expect(await readdir(dir)).toEqual(["folder"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
