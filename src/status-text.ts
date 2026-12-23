/**
 * Shared renderers for the confluence status and check payloads: the TUI
 * dialogs and the Desktop panel show the same lines, so there is one source
 * of truth for the wording. Both payloads carry no secrets.
 *
 * The GUI has its own copy at gui/status-text.ts: the Desktop sandbox
 * refuses to require files outside the gui/ script folder. Keep the two
 * files identical — a test asserts it.
 */
import type { ConfluenceCheck, ConfluenceStatus } from "./rpc.ts";

const SOURCE_LABELS: Record<string, string> = {
  env: "environment",
  loader: "env-loader",
  mixed: "environment + env-loader",
  missing: "not set",
};

/** The `Connection:` line shared by the status and the check views. */
export function connectionLine(status: ConfluenceStatus): string {
  const source = status.source ?? "missing";
  return `Connection: ${status.configured ? "configured" : "not configured"} (${SOURCE_LABELS[source] ?? source})`;
}

/** Render the names-only status into lines. */
export function statusLines(status: ConfluenceStatus): string[] {
  const lines = [connectionLine(status)];
  if (status.baseUrl) lines.push(`Instance: ${status.baseUrl}`);
  lines.push(`Read-only: ${status.readOnly ? "yes (CONFLUENCE_READONLY=1)" : "no"}`);
  lines.push(`Tools registered: ${status.tools}`);
  // Older server parts (<=0.2.0) do not send `problems`; guard the read.
  const problems = status.problems ?? [];
  lines.push(problems.length > 0 ? `Problems: ${problems.join("; ")}` : "Problems: none");
  return lines;
}

/** Render the live check result into lines, with the status as context. */
export function checkLines(check: ConfluenceCheck, status: ConfluenceStatus): string[] {
  if (!status.configured) {
    return [
      connectionLine(status),
      "Check skipped: nothing to check",
      `Problems: ${(status.problems ?? []).join("; ")}`,
    ];
  }
  const lines = [`Instance: ${status.baseUrl}`];
  if (check.ok) {
    lines.push(`Reachable: yes (HTTP ${check.httpStatus ?? 200})`);
    lines.push(`User: ${check.username ?? "(unknown)"}`);
    lines.push(`Token: accepted${check.userType ? ` (type: ${check.userType})` : ""}`);
  } else {
    lines.push(`Reachable: ${check.httpStatus !== undefined ? `no (HTTP ${check.httpStatus})` : "no"}`);
    lines.push(`Error: ${check.error ?? "unknown error"}`);
  }
  lines.push(`Read-only: ${status.readOnly ? "yes (CONFLUENCE_READONLY=1)" : "no"}`);
  return lines;
}

/** Render the status as one text block (TUI dialog). */
export function formatStatus(status: ConfluenceStatus): string {
  return statusLines(status).join("\n");
}

/** Render the check as one text block (TUI dialog). */
export function formatCheck(check: ConfluenceCheck, status: ConfluenceStatus): string {
  return checkLines(check, status).join("\n");
}
