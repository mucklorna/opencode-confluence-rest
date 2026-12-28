/**
 * Confluence plugin for OpenCode — server part.
 *
 * The client is created lazily per location and re-created after every
 * `session.created`, so the plugin also loads when Confluence is not
 * configured; the error surfaces only when a tool runs. Connection values come
 * from the process environment first and from the opencode-env-loader plugin
 * (its `values` RPC) second; when env-loader is not installed the plugin
 * degrades to the process environment alone. Write confirmations ride the
 * session's permission rules: an unmatched rule defaults to `ask` and headless
 * runs refuse the prompt, so writes and downloads stay safe without a UI.
 */
import { readFile, stat } from "node:fs/promises";
import { Plugin } from "@opencode/plugin";
import { EnvLoader } from "@mucklorna/opencode-env-loader/rpc";
import { createClient, type ConfluenceClient } from "./client.ts";
import { resolveConfig, type LoaderValues } from "./config.ts";
import { writeFileAtomic } from "./files.ts";
import { formatResult } from "./format.ts";
import { Confluence, type ConfigSource, type ConfluenceStatus } from "./rpc.ts";
import { createTools, type ToolCall } from "./tools/index.ts";

/** Guard the env-loader payload: anything that is not a plain map degrades to `{}`. */
function toLoaderValues(values: unknown): LoaderValues {
  if (typeof values !== "object" || values === null) return {};
  return values as LoaderValues;
}

/** Injectable dependency overrides used by tests to avoid RPC, env and fs. */
export interface ConfluencePluginOverrides {
  /** Replaces the env-loader `values` RPC; may reject to simulate a missing env-loader. */
  loaderValues?: () => Promise<LoaderValues>;
  /** Replaces client creation; receives the values map the config would resolve from. */
  resolveClient?: (values: LoaderValues) => ConfluenceClient;
  readFile?: (path: string) => Promise<Uint8Array>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  statSize?: (path: string) => Promise<number>;
}

/** The permission action every Confluence write and download asserts. */
const PERMISSION_ACTION = "confluence";

/**
 * Build the plugin definition with injectable dependencies for tests.
 * The default export supplies the real ones and is what OpenCode loads.
 */
export function defineConfluencePlugin(overrides: ConfluencePluginOverrides = {}) {
  return Plugin.define({
    id: "confluence-rest",
    async setup(ctx) {
      const loadValues = overrides.loaderValues ?? (async () => ctx.rpc(EnvLoader).values({}));

      /** Missing env-loader, RPC errors and malformed payloads all degrade to `{}`. */
      const loadValuesSafe = async (): Promise<LoaderValues> => {
        try {
          return toLoaderValues(await loadValues());
        } catch {
          return {};
        }
      };

      let values: LoaderValues = await loadValuesSafe();
      let current: ConfluenceClient | undefined;
      const ensure = (): ConfluenceClient => {
        current ??= overrides.resolveClient
          ? overrides.resolveClient(values)
          : createClient(resolveConfig(process.env, values));
        return current;
      };

      /**
       * Names-only status for the RPC, TUI and GUI. Never includes the
       * token; the URL is the one non-secret piece users need to verify the
       * instance. Recomputed on every call so a refresh is always live.
       */
      const buildStatus = (): ConfluenceStatus => {
        const fromEnv = (key: string) => (process.env[key]?.trim() || undefined) !== undefined;
        const fromLoader = (key: string) => (values[key]?.trim() || undefined) !== undefined;
        const urlSet = fromEnv("CONFLUENCE_URL") || fromLoader("CONFLUENCE_URL");
        const tokenSet = fromEnv("CONFLUENCE_TOKEN") || fromLoader("CONFLUENCE_TOKEN");
        const problems: string[] = [];
        if (!urlSet) problems.push("CONFLUENCE_URL is not set (env or opencode-env-loader)");
        if (!tokenSet) problems.push("CONFLUENCE_TOKEN is not set (env or opencode-env-loader)");

        const origins = (["CONFLUENCE_URL", "CONFLUENCE_TOKEN"] as const)
          .map((key) => (fromEnv(key) ? "env" : fromLoader(key) ? "loader" : undefined))
          .filter((origin) => origin !== undefined);
        const unique = [...new Set(origins)];
        const source: ConfigSource =
          unique.length === 0 ? "missing" : unique.length === 1 ? unique[0]! : "mixed";

        let baseUrl: string | undefined;
        let readOnly = false;
        if (urlSet && tokenSet) {
          try {
            const config = resolveConfig(process.env, values);
            baseUrl = config.baseUrl;
            readOnly = config.readOnly;
          } catch (error) {
            problems.push(error instanceof Error ? error.message : String(error));
          }
        }
        return { configured: urlSet && tokenSet, source, baseUrl, readOnly, tools: tools.length, problems };
      };

      const client: ConfluenceClient = {
        get config() {
          return ensure().config;
        },
        json: (method, path, options) => ensure().json(method, path, options),
        upload: (path, files, fields, options) => ensure().upload(path, files, fields, options),
        download: (url, options) => ensure().download(url, options),
      };

      const tools = createTools({
        client,
        readFile: overrides.readFile ?? (async (path) => new Uint8Array(await readFile(path))),
        writeFile: overrides.writeFile ?? writeFileAtomic,
        statSize:
          overrides.statSize ??
          (async (path) => {
            const info = await stat(path);
            if (!info.isFile()) throw new Error(`Not a file: ${path}`);
            return info.size;
          }),
      });

      await ctx.tool.transform((editor) => {
        for (const tool of tools) {
          editor.add({
            name: tool.name,
            description: tool.description,
            input: tool.input,
            execute: async (input, context) => {
              const call: ToolCall = {
                signal: context.signal,
                confirm: async (action) => {
                  await ctx.permission.assert({
                    sessionID: context.sessionID,
                    agent: context.agent,
                    source: { type: "tool", messageID: context.messageID, id: context.id },
                    action: PERMISSION_ACTION,
                    resources: [action],
                    save: [action],
                  });
                  return true;
                },
              };
              const result = await tool.run(input, call);
              return { content: formatResult(result) };
            },
          });
        }
      });

      await ctx.rpc.register(Confluence, {
        status: async () => buildStatus(),
        check: async (_input, context) => {
          const status = buildStatus();
          if (!status.configured) {
            return { ok: false, error: status.problems.join("; ") };
          }
          try {
            const user = await client.json<{ type?: string; username?: string }>(
              "GET",
              "/rest/api/user/current",
              { signal: context.signal },
            );
            // A rejected token reads as anonymous on instances that allow it.
            if (user?.type === "anonymous") {
              return { ok: false, userType: "anonymous", httpStatus: 200, error: "the token was rejected (anonymous)" };
            }
            return { ok: true, username: user?.username, userType: user?.type, httpStatus: 200 };
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const httpStatus = Number.isFinite((error as { status?: number })?.status)
              ? (error as { status?: number }).status
              : undefined;
            return { ok: false, httpStatus, error: message };
          }
        },
      });

      const controller = new AbortController();
      void (async () => {
        try {
          for await (const _event of ctx.event.subscribe({
            types: ["session.created"],
            signal: controller.signal,
          })) {
            // New session, new values: env-loader refreshes on session start.
            values = await loadValuesSafe();
            current = undefined;
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          console.warn(`confluence-rest: session watch failed (${String(error)})`);
        }
      })();

      return () => {
        controller.abort();
      };
    },
  });
}

/** The plugin definition with real dependencies: ready for OpenCode's plugin loader. */
export default defineConfluencePlugin();
