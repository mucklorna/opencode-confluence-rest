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
import { readFile, writeFile } from "node:fs/promises";
import { Plugin } from "@opencode/plugin";
import { EnvLoader } from "@mucklorna/opencode-env-loader/rpc";
import { createClient, type ConfluenceClient } from "./client.ts";
import { resolveConfig, type LoaderValues } from "./config.ts";
import { formatResult } from "./format.ts";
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
        writeFile:
          overrides.writeFile ??
          (async (path, data) => {
            await writeFile(path, data);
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

      const controller = new AbortController();
      void (async () => {
        try {
          for await (const _event of await ctx.event.subscribe({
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
