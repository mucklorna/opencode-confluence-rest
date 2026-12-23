/**
 * confluence-rest — TUI part. Exposes the `/confluence` slash command with a
 * names-only status dialog: connection facts, read-only flag and problems.
 * The token never reaches the UI; the server part already guarantees that.
 */
import { Plugin } from "@opencode/plugin/tui";
import { Confluence, type ConfluenceStatus } from "./rpc.ts";

/**
 * RPC clients reject with plain failure objects ({ _tag, type, message }),
 * not Error instances; render every shape without losing the reason.
 */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const failure = error as { _tag?: unknown; type?: unknown; message?: unknown };
    const parts: string[] = [];
    if (typeof failure.type === "string") parts.push(failure.type);
    else if (typeof failure._tag === "string") parts.push(failure._tag);
    if (typeof failure.message === "string") parts.push(failure.message);
    if (parts.length > 0) return parts.join(": ");
    try {
      return JSON.stringify(error);
    } catch {
      return "[unserializable error]";
    }
  }
  return String(error);
}

/** Render the names-only status into dialog lines. */
export function formatStatus(status: ConfluenceStatus): string {
  const sourceLabels: Record<string, string> = {
    env: "environment",
    loader: "env-loader",
    mixed: "environment + env-loader",
    missing: "not set",
  };
  const lines = [
    `Connection: ${status.configured ? "configured" : "not configured"} (${sourceLabels[status.source] ?? status.source})`,
  ];
  if (status.baseUrl) lines.push(`Instance: ${status.baseUrl}`);
  lines.push(`Read-only: ${status.readOnly ? "yes (CONFLUENCE_READONLY=1)" : "no"}`);
  lines.push(`Tools registered: ${status.tools}`);
  lines.push(status.problems.length > 0 ? `Problems: ${status.problems.join("; ")}` : "Problems: none");
  return lines.join("\n");
}

/** Render the live check result into dialog lines. */
export function formatCheck(check: import("./rpc.ts").ConfluenceCheck, status: ConfluenceStatus): string {
  const lines: string[] = [];
  if (!status.configured) {
    lines.push("Connection: not configured — nothing to check");
    lines.push(`Problems: ${status.problems.join("; ")}`);
    return lines.join("\n");
  }
  lines.push(`Instance: ${status.baseUrl}`);
  if (check.ok) {
    lines.push(`Reachable: yes (HTTP ${check.httpStatus ?? 200})`);
    lines.push(`User: ${check.username ?? "(unknown)"}`);
    lines.push(`Token: accepted${check.userType ? ` (type: ${check.userType})` : ""}`);
  } else {
    lines.push(`Reachable: ${check.httpStatus !== undefined ? `no (HTTP ${check.httpStatus})` : "no"}`);
    lines.push(`Error: ${check.error ?? "unknown error"}`);
  }
  return lines.join("\n");
}

/** The TUI part definition: the `/confluence` status and check commands. */
export default Plugin.define({
  id: "confluence-rest.tui",
  setup(context) {
    const confluence = context.client.rpc(Confluence);

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "confluence.status",
          title: "Confluence: show status",
          group: "Confluence",
          palette: true,
          slash: { name: "confluence", aliases: ["confluencestatus"] },
          enabled: () => true,
          run: async () => {
            try {
              const status = (await confluence.status?.({})) as ConfluenceStatus | undefined;
              if (!status) {
                await context.ui.dialog.alert({
                  title: "Confluence",
                  message: "Status unavailable: the confluence-rest server part is not active.",
                });
                return;
              }
              await context.ui.dialog.alert({ title: "Confluence", message: formatStatus(status) });
            } catch (error) {
              await context.ui.dialog.alert({
                title: "Confluence",
                message: `Status unavailable: ${describeError(error)}`,
              });
            }
          },
        },
        {
          id: "confluence.check",
          title: "Confluence: check connection",
          group: "Confluence",
          palette: true,
          slash: { name: "confluence-check", aliases: ["confluencecheck"] },
          enabled: () => true,
          run: async () => {
            try {
              const status = (await confluence.status?.({})) as ConfluenceStatus | undefined;
              const check = (await confluence.check?.({})) as import("./rpc.ts").ConfluenceCheck | undefined;
              if (!status || !check) {
                await context.ui.dialog.alert({
                  title: "Confluence check",
                  message: "Check unavailable: the confluence-rest server part is not active.",
                });
                return;
              }
              await context.ui.dialog.alert({ title: "Confluence check", message: formatCheck(check, status) });
            } catch (error) {
              await context.ui.dialog.alert({
                title: "Confluence check",
                message: `Check unavailable: ${describeError(error)}`,
              });
            }
          },
        },
      ],
      bindings: ["confluence.status", "confluence.check"],
    }));
  },
});
