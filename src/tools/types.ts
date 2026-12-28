/** Shared tool contracts between domain modules and the OpenCode adapter. */

import type { ConfluenceClient } from "../client.ts";

/** Plain JSON Schema object describing a tool's input, as OpenCode accepts it. */
export type JsonSchema = Record<string, unknown>;

/** Injected dependencies used by every tool definition. */
export interface ToolDeps {
  client: ConfluenceClient;
  readFile: (path: string) => Promise<Uint8Array>;
  writeFile: (path: string, data: Uint8Array) => Promise<void>;
  /** Optional size probe used to reject oversized uploads before confirmation and reading. */
  statSize?: (path: string) => Promise<number>;
}

/** Per-invocation context: confirmation bound to the call's session and its signal. */
export interface ToolCall {
  confirm: (action: string) => Promise<boolean>;
  signal?: AbortSignal;
}

/** Tool definition independent of the OpenCode Plugin API for direct unit tests. */
export interface ConfluenceTool {
  name: string;
  description: string;
  input: JsonSchema;
  run: (args: any, call: ToolCall) => Promise<unknown>;
}
