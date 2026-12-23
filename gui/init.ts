/**
 * confluence-rest — GUI window half for OpenCode Desktop. Shows the
 * names-only connection status in a session side panel; the token never
 * reaches the UI.
 */
import plugin from "@opencode/plugin";
import ui from "@opencode/ui";

interface ConfluenceStatusView {
  configured: boolean;
  source?: string;
  baseUrl?: string;
  readOnly: boolean;
  tools: number;
  problems: string[];
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server");
  const Layout = ctx.GetService("Layout");
  const changed = ctx.CreateSignal();
  let state: {
    tag: "loading" | "ready" | "error";
    attempt: number;
    status: ConfluenceStatusView | null;
    error: string;
  } = { tag: "loading", attempt: 0, status: null, error: "" };

  function refresh(): void {
    const attempt = state.attempt + 1;
    state = { tag: "loading", attempt, status: state.status, error: "" };
    changed.Fire();
    task.spawn(async () => {
      const result = await Server.RpcAsync("confluence", "status", {});
      if (state.attempt !== attempt) return;
      state = result.ok
        ? { tag: "ready", attempt, status: result.json as ConfluenceStatusView, error: "" }
        : { tag: "error", attempt, status: null, error: result.error ?? "Request failed" };
      changed.Fire();
    });
  }

  refresh();

  ctx.AddPanel({
    id: "main",
    title: "Confluence",
    render: (view, _props) =>
      view.Memo("panel", `${state.attempt}:${state.tag}`, () => {
        if (state.tag !== "ready" || !state.status) {
          return ui.col({ pad: 16, gap: 8, fill: "bg-base" }, [
            ui.text(state.tag === "error" ? `Status unavailable: ${state.error}` : "Loading…", {
              color: "text-weak",
            }),
            ui.button({ text: "Retry", size: "small", onPress: view.Handler(() => refresh()) }),
          ]);
        }
        const status = state.status;
        const sourceLabels: Record<string, string> = {
          env: "environment",
          loader: "env-loader",
          mixed: "environment + env-loader",
          missing: "not set",
        };
        const rows = [
          ui.text(`Connection: ${status.configured ? "configured" : "not configured"}`, { weight: "semibold" }),
          ui.text(`Values: ${sourceLabels[status.source ?? "missing"] ?? status.source}`, { color: "text-weak" }),
        ];
        if (status.baseUrl) {
          rows.push(ui.text(`Instance: ${status.baseUrl}`, { color: "text-weak" }));
        }
        rows.push(ui.text(`Read-only: ${status.readOnly ? "yes (CONFLUENCE_READONLY=1)" : "no"}`, { color: "text-weak" }));
        rows.push(ui.text(`Tools registered: ${status.tools}`, { color: "text-weak" }));
        if (status.problems.length > 0) {
          rows.push(ui.text(`Problems: ${status.problems.join("; ")}`, { color: "status-danger" }));
        }
        rows.push(ui.button({ text: "Refresh", size: "small", onPress: view.Handler(() => refresh()) }));
        return ui.col({ pad: 16, gap: 8, fill: "bg-base" }, rows);
      }),
  });

  ctx.AddCommand({
    id: "toggle",
    title: "Confluence: toggle panel",
    bind: "mod+alt+c",
    run: () => Layout.TogglePanel("main"),
  });
});
