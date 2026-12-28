/**
 * Confluence connection configuration.
 *
 * Reads the process environment first and falls back to the values delivered
 * by the opencode-env-loader plugin (its user `.env`, extra files and the
 * approved project `.env`). Errors name the missing key, never its value.
 */

/** Resolved connection settings for one Confluence Data Center instance. */
export interface ConfluenceConfig {
  /** Instance base URL without a trailing slash and without query/hash. */
  baseUrl: string;
  /** Personal Access Token. */
  token: string;
  /** When true, every Confluence write is refused before any request is made. */
  readOnly: boolean;
  /** Upload/download size cap in bytes; defaults to {@link DEFAULT_MAX_TRANSFER_MB} MiB. */
  maxTransferBytes?: number;
}

/** Default upload/download cap in MiB when `CONFLUENCE_MAX_TRANSFER_MB` is not set. */
export const DEFAULT_MAX_TRANSFER_MB = 50;

/** Default upload/download cap in bytes. */
export const DEFAULT_MAX_TRANSFER_BYTES = DEFAULT_MAX_TRANSFER_MB * 1024 * 1024;

const TRUTHY = new Set(["1", "true", "yes", "on"]);

function parseReadOnly(raw: string): boolean {
  return TRUTHY.has(raw.trim().toLowerCase());
}

function parseMaxTransferBytes(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_MAX_TRANSFER_BYTES;
  const mb = Number(trimmed);
  if (!Number.isFinite(mb) || mb <= 0) {
    throw new Error("CONFLUENCE_MAX_TRANSFER_MB must be a positive number.");
  }
  return Math.floor(mb * 1024 * 1024);
}

/** Environment map used for config resolution (usually `process.env`). */
export type Env = Record<string, string | undefined>;

/** Key→value map delivered by the opencode-env-loader plugin's `values` RPC. */
export type LoaderValues = Record<string, string>;

function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("CONFLUENCE_URL must be a valid http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("CONFLUENCE_URL must use http or https.");
  }
  if (url.username || url.password) {
    throw new Error("CONFLUENCE_URL must not contain credentials.");
  }
  if (url.search || url.hash) {
    throw new Error("CONFLUENCE_URL must not contain query or hash.");
  }
  return raw.replace(/\/+$/, "");
}

/**
 * Resolve the instance URL, token and read-only flag, preferring the process
 * environment and falling back to the env-loader values. Empty env values fall
 * back to the loader. Throws a message naming the missing key, never its value.
 */
export function resolveConfig(env: Env = process.env, loaderValues: LoaderValues = {}): ConfluenceConfig {
  const pick = (key: string): string => {
    const direct = env[key]?.trim() ?? "";
    if (direct) return direct;
    return loaderValues[key]?.trim() ?? "";
  };

  const baseUrl = pick("CONFLUENCE_URL");
  const token = pick("CONFLUENCE_TOKEN");

  if (!baseUrl) throw new Error("CONFLUENCE_URL is not set (env or opencode-env-loader)");
  if (!token) throw new Error("CONFLUENCE_TOKEN is not set (env or opencode-env-loader)");
  return {
    baseUrl: normalizeBaseUrl(baseUrl),
    token,
    readOnly: parseReadOnly(pick("CONFLUENCE_READONLY")),
    maxTransferBytes: parseMaxTransferBytes(pick("CONFLUENCE_MAX_TRANSFER_MB")),
  };
}
