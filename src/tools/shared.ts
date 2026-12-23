/** Shared input schemas and path builders for Confluence tools. */

import { apiPath } from "../format.ts";
import type { JsonSchema } from "./types.ts";

/** Required non-empty string field, shared by every id/label/path argument. */
export const idSchema: JsonSchema = { type: "string", minLength: 1 };

/** Build `/rest/api/content/{id}` with an encoded id and optional encoded suffixes. */
export function contentPath(id: string, ...segments: string[]): string {
  return apiPath("content", id, ...segments);
}

/** Wrap a storage-format body the way Confluence expects it. */
export function storageBody(value: string) {
  return { storage: { value, representation: "storage" } };
}

/** Shared pagination fields for list tools (optional, so never listed as required). */
export const pagination: Record<string, JsonSchema> = {
  limit: { type: "integer", minimum: 1, description: "Maximum items to return." },
  start: { type: "integer", minimum: 0, description: "Pagination start offset." },
};
