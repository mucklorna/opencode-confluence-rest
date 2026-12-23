/**
 * confluence-rest — GUI window half for OpenCode Desktop. Shows the
 * names-only connection status in a session side panel; the token never
 * reaches the UI.
 */
import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import { statusLines } from "./status-text.ts";

interface ConfluenceStatusView {
  configured: boolean;
  source?: "env" | "loader" | "mixed" | "missing";
  baseUrl?: string;
  readOnly: boolean;
  tools: number;
  problems?: string[];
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

  /**
   * The HTTP body wraps the payload in an `output` key; RpcAsync returns
   * the raw body, so unwrap it here (the TUI's client.rpc does it itself).
   */
  function unwrap(result: { ok: boolean; json?: unknown; error?: string }): unknown {
    return (result.json as { output?: unknown } | undefined)?.output;
  }

  function refresh(): void {
    const attempt = state.attempt + 1;
    state = { tag: "loading", attempt, status: state.status, error: "", check: null, checking: false };
    changed.Fire();
    task.spawn(async () => {
      const result = await Server.RpcAsync("confluence", "status", {});
      if (state.attempt !== attempt) return;
      const json = unwrap(result) as ConfluenceStatusView | undefined;
      state =
        result.ok && json
          ? { tag: "ready", attempt, status: json, error: "", check: null, checking: false }
          : {
              tag: "error",
              attempt,
              status: null,
              error: result.error ?? (result.ok ? "Empty status response" : "Request failed"),
              check: null,
              checking: false,
            };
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
      const json = unwrap(result) as ConfluenceCheckView | undefined;
      state = {
        ...state,
        checking: false,
        check:
          result.ok && json
            ? json
            : { ok: false, error: result.error ?? (result.ok ? "Empty check response" : "Request failed") },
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
        const lines = statusLines({
          configured: status.configured,
          source: status.source ?? "missing",
          baseUrl: status.baseUrl,
          readOnly: status.readOnly,
          tools: status.tools,
          problems: status.problems ?? [],
        });
        const rows = [
          ui.text(lines[0] ?? "Connection: unknown", { weight: "semibold" }),
          ui.text(lines[1] ?? "", { color: "text-weak" }),
          ui.text(lines[2] ?? "", { color: "text-weak" }),
          ui.text(lines[3] ?? "", { color: "text-weak" }),
        ];
        // Older server parts (<=0.2.0) do not send `problems`; statusLines
        // guards the read and always renders a Problems line.
        const problemsLine = lines[4] ?? "";
        if (problemsLine !== "Problems: none") {
          rows.push(ui.text(problemsLine, { color: "status-danger" }));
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
