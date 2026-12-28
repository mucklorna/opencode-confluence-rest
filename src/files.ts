/** Filesystem helpers that keep local writes safe and atomic. */

import { randomUUID } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";

/**
 * Write bytes through a sibling temporary file and rename it over the target,
 * so a failed or interrupted write never leaves a truncated target file.
 */
export async function writeFileAtomic(path: string, data: Uint8Array): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, data);
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}
