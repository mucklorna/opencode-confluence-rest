/**
 * confluence-rest — TUI part. Exposes the `/confluence` slash command with a
 * names-only status dialog: connection facts, read-only flag and problems.
 * The token never reaches the UI; the server part already guarantees that.
 */
import { Plugin } from "@opencode/plugin/tui";
import { Confluence, type ConfluenceStatus } from "./rpc.ts";
import { formatCheck, formatStatus } from "./status-text.ts";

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
