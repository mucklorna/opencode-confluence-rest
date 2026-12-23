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

interface ConfluenceCheckView {
  ok: boolean;
  username?: string;
  userType?: string;
  httpStatus?: number;
  error?: string;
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
    check: ConfluenceCheckView | null;
    checking: boolean;
  } = { tag: "loading", attempt: 0, status: null, error: "", check: null, checking: false };

  function refresh(): void {
    const attempt = state.attempt + 1;
    state = { tag: "loading", attempt, status: state.status, error: "", check: null, checking: false };
    changed.Fire();
    task.spawn(async () => {
      const result = await Server.RpcAsync("confluence", "status", {});
      if (state.attempt !== attempt) return;
      state = result.ok
        ? { tag: "ready", attempt, status: result.json as ConfluenceStatusView, error: "", check: null, checking: false }
        : { tag: "error", attempt, status: null, error: result.error ?? "Request failed", check: null, checking: false };
      changed.Fire();
    });
  }

  function runCheck(): void {
    if (state.checking) return;
    const attempt = state.attempt;
    state = { ...state, checking: true, check: null };
    changed.Fire();
    task.spawn(async () => {
      const result = await Server.RpcAsync("confluence", "check", {});
      if (state.attempt !== attempt) return;
      state = {
        ...state,
        checking: false,
        check: result.ok
          ? (result.json as ConfluenceCheckView)
          : { ok: false, error: result.error ?? "Request failed" },
      };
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
        // Older server parts (<=0.2.0) do not send `problems`; guard the read.
        const problems = status.problems ?? [];
        if (problems.length > 0) {
          rows.push(ui.text(`Problems: ${problems.join("; ")}`, { color: "status-danger" }));
        }
        if (state.check) {
          const check = state.check;
          if (check.ok) {
            rows.push(ui.text(`Reachable: yes (HTTP ${check.httpStatus ?? 200})`, { color: "status-success" }));
            rows.push(ui.text(`User: ${check.username ?? "(unknown)"}`, { color: "text-weak" }));
          } else {
            rows.push(
              ui.text(
                `Reachable: ${check.httpStatus !== undefined ? `no (HTTP ${check.httpStatus})` : "no"}`,
                { color: "status-danger" },
              ),
            );
            rows.push(ui.text(`Error: ${check.error ?? "unknown error"}`, { color: "status-danger" }));
          }
        } else if (state.checking) {
          rows.push(ui.text("Checking…", { color: "text-weak" }));
        }
        rows.push(
          ui.row({ gap: 8 }, [
            ui.button({ text: "Refresh", size: "small", onPress: view.Handler(() => refresh()) }),
            ui.button({
              text: "Check",
              size: "small",
              disabled: state.checking || !status.configured,
              onPress: view.Handler(() => runCheck()),
            }),
          ]),
        );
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
