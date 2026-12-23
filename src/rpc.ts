/**
 * RPC contract of the confluence plugin: a names-only session status for
 * clients and the Desktop panel. The token never appears anywhere in the
 * payload — the server part already guarantees that.
 */
import { Rpc } from "@opencode/plugin/rpc";

/** How the connection values were resolved for this location. */
export type ConfigSource = "env" | "loader" | "mixed" | "missing";

/** Current plugin status, safe to display: facts and names, never the token. */
export type ConfluenceStatus = {
  readonly configured: boolean;
  /** Where each connection value came from: env, loader, mixed or missing. */
  readonly source: ConfigSource;
  /** Instance base URL; present only when the config resolves. */
  readonly baseUrl?: string;
  readonly readOnly: boolean;
  readonly tools: number;
  /** Non-fatal diagnostics: why the config is missing, without values. */
  readonly problems: readonly string[];
};

const statusSchema = {
  type: "object",
  properties: {
    configured: { type: "boolean" },
    source: { type: "string", enum: ["env", "loader", "mixed", "missing"] },
    baseUrl: { type: "string" },
    readOnly: { type: "boolean" },
    tools: { type: "number" },
    problems: { type: "array", items: { type: "string" } },
  },
  required: ["configured", "source", "readOnly", "tools", "problems"],
  additionalProperties: false,
} as const;

const emptyInput = { type: "object", additionalProperties: false } as const;

/** RPC methods exposed by the server part. */
export const Confluence = Rpc.define({
  id: "confluence",
  methods: {
    status: { input: emptyInput, output: statusSchema },
  },
  events: {},
});
