import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import defaultPlugin, { defineConfluencePlugin } from "../src/index.ts";
import type { ConfluenceClient, UploadFile } from "../src/client.ts";

/** Permission assertion input the adapter passes to `ctx.permission.assert`. */
interface AskInput {
  sessionID: string;
  agent?: string;
  action: string;
  resources: string[];
  save?: string[];
  source?: { type: "tool"; messageID: string; id: string };
}

/** Fake `event.subscribe` that parks on a promise until `fire()` or abort. */
function fakeEvents() {
  let wake: (() => void) | undefined;
  const fire = () => wake?.();
  const subscribe = (opts: { types?: readonly string[]; signal?: AbortSignal }) => ({
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        await new Promise<void>((resolve) => {
          wake = () => resolve();
          if (opts?.signal?.aborted) return resolve();
          opts?.signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        if (opts?.signal?.aborted) return { done: true as const, value: undefined };
        return { done: false as const, value: { type: "session.created", data: { sessionID: "s1" } } };
      },
    }),
  });
  return { fire, subscribe };
}

/** Fake plugin context: captures tool registrations, permission asks and values. */
function fakeContext(options: {
  values?: unknown;
  rpcError?: Error;
  permission?: (input: AskInput) => Promise<void>;
  failEvents?: boolean;
} = {}) {
  const added: any[] = [];
  const asks: AskInput[] = [];
  const state: { values: unknown; rpcImpl?: Record<string, (...args: any[]) => Promise<unknown>> } = {
    values: options.values ?? {},
  };
  const events = fakeEvents();
  const failingSubscribe = (): never => {
    throw new Error("no events here");
  };
  const ctx = {
    tool: {
      transform: async (fn: (editor: any) => void) => fn({ add: (tool: any) => added.push(tool) }),
    },
    rpc: Object.assign(
      () => ({
        values: async () => {
          if (options.rpcError) throw options.rpcError;
          return state.values;
        },
      }),
      {
        register: async (_definition: unknown, impl: Record<string, (...args: any[]) => Promise<unknown>>) => {
          state.rpcImpl = impl;
          return { dispose: async () => {} };
        },
      },
    ),
    permission: {
      assert: async (input: AskInput) => {
        asks.push(input);
        await options.permission?.(input);
      },
    },
    event: {
      subscribe: options.failEvents ? failingSubscribe : events.subscribe,
    },
  };
  return { ctx, added, asks, fire: events.fire, setValues: (values: unknown) => (state.values = values), state };
}

function fakeClient(json: (method: string, path: string, options?: any) => unknown = () => ({ ok: true })) {
  const calls: any[] = [];
  const client = {
    config: { baseUrl: "https://x.test", token: "t", readOnly: false },
    json: async (method: string, path: string, options?: any) => {
      calls.push({ method, path, options });
      return json(method, path, options);
    },
    upload: async () => ({ id: "a1" }),
    download: async () => new Uint8Array([1]),
  } as unknown as ConfluenceClient;
  return { client, calls };
}

const rpcCall = () => ({ signal: new AbortController().signal, error: () => { throw new Error("unused"); } });

const callContext = () => ({
  sessionID: "ses_test",
  agent: "build",
  messageID: "msg_1",
  id: "call_1",
  signal: new AbortController().signal,
});

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function setup(plugin: { setup: (ctx: unknown) => Promise<unknown> }, ctx: unknown) {
  return plugin.setup(ctx) as Promise<() => Promise<void> | void>;
}

const findTool = (added: any[], name: string) => {
  const tool = added.find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} was not registered`);
  return tool;
};

describe("plugin adapter", () => {
  test("registers all 21 tools with JSON Schema inputs", async () => {
    const { ctx, added } = fakeContext();
    await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
    expect(added).toHaveLength(21);
    expect(added.map((t: any) => t.name)).toContain("confluence_api");
    expect(findTool(added, "confluence_search").input).toMatchObject({ type: "object", required: ["cql"] });
    expect(findTool(added, "confluence_create_page").input).toMatchObject({
      type: "object",
      required: ["spaceKey", "title", "body"],
    });
  });

  test("formats JSON results as text content", async () => {
    const { ctx, added } = fakeContext();
    await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
    const result = await findTool(added, "confluence_search").execute({ cql: "type=page" }, callContext());
    expect(result.content).toBe(JSON.stringify({ ok: true }, null, 2));
  });

  test("renders undefined results as empty text", async () => {
    const { ctx, added } = fakeContext();
    await setup(defineConfluencePlugin({ resolveClient: () => fakeClient(() => undefined).client }), ctx);
    const result = await findTool(added, "confluence_delete_page").execute({ id: "1" }, callContext());
    expect(result.content).toBe("");
  });

  test("propagates tool errors as rejections", async () => {
    const { ctx, added } = fakeContext();
    await setup(
      defineConfluencePlugin({
        resolveClient: () =>
          fakeClient(() => {
            throw new Error("boom");
          }).client,
      }),
      ctx,
    );
    await expect(findTool(added, "confluence_search").execute({ cql: "x" }, callContext())).rejects.toThrow("boom");
  });

  test("asserts the confluence permission before a write", async () => {
    const { ctx, added, asks } = fakeContext();
    const { client, calls } = fakeClient();
    await setup(defineConfluencePlugin({ resolveClient: () => client }), ctx);
    await findTool(added, "confluence_create_page").execute(
      { spaceKey: "DOC", title: "T", body: "<p>x</p>" },
      callContext(),
    );
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({
      sessionID: "ses_test",
      agent: "build",
      action: "confluence",
      resources: ['Create page "T" in space DOC'],
      save: ['Create page "T" in space DOC'],
      source: { type: "tool", messageID: "msg_1", id: "call_1" },
    });
    expect(calls).toHaveLength(1);
  });

  test("a denied permission propagates and skips the request", async () => {
    const { ctx, added, asks } = fakeContext({
      permission: async () => {
        throw new Error("the user declined");
      },
    });
    const { client, calls } = fakeClient();
    await setup(defineConfluencePlugin({ resolveClient: () => client }), ctx);
    await expect(
      findTool(added, "confluence_delete_page").execute({ id: "1" }, callContext()),
    ).rejects.toThrow(/declined/);
    expect(calls).toHaveLength(0);
    expect(asks).toHaveLength(1);
  });

  test("reads never ask for permission", async () => {
    const { ctx, added, asks } = fakeContext();
    await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
    await findTool(added, "confluence_list_spaces").execute({}, callContext());
    expect(asks).toHaveLength(0);
  });

  test("passes env-loader values to client creation", async () => {
    const { ctx, added } = fakeContext({
      values: { CONFLUENCE_URL: "https://rpc.test", CONFLUENCE_TOKEN: "rpc-tok" },
    });
    const seen: Array<Record<string, string>> = [];
    await setup(
      defineConfluencePlugin({
        resolveClient: (values) => {
          seen.push({ ...values });
          return fakeClient().client;
        },
      }),
      ctx,
    );
    await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
    expect(seen).toEqual([{ CONFLUENCE_URL: "https://rpc.test", CONFLUENCE_TOKEN: "rpc-tok" }]);
  });

  test("degrades to an empty map when the env-loader RPC fails", async () => {
    const { ctx, added } = fakeContext({ rpcError: new Error("no env-loader") });
    const seen: Array<Record<string, string>> = [];
    await setup(
      defineConfluencePlugin({
        resolveClient: (values) => {
          seen.push({ ...values });
          return fakeClient().client;
        },
      }),
      ctx,
    );
    await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
    expect(seen).toEqual([{}]);
  });

  test("degrades to an empty map when the env-loader payload is not an object", async () => {
    const { ctx, added } = fakeContext({ values: "oops" });
    const seen: Array<Record<string, string>> = [];
    await setup(
      defineConfluencePlugin({
        resolveClient: (values) => {
          seen.push({ ...values });
          return fakeClient().client;
        },
      }),
      ctx,
    );
    await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
    expect(seen).toEqual([{}]);
  });

  test("default definition resolves config and uses global fetch on first call", async () => {
    const { ctx, added } = fakeContext({ rpcError: new Error("no env-loader") });
    const prev = {
      url: process.env.CONFLUENCE_URL,
      token: process.env.CONFLUENCE_TOKEN,
      readOnly: process.env.CONFLUENCE_READONLY,
      fetch: globalThis.fetch,
    };
    process.env.CONFLUENCE_URL = "https://x.test";
    process.env.CONFLUENCE_TOKEN = "tok";
    process.env.CONFLUENCE_READONLY = "0";
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;
    try {
      await setup(defaultPlugin, ctx);
      const result = await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
      expect(JSON.parse(result.content as string)).toEqual({ ok: true });
    } finally {
      globalThis.fetch = prev.fetch;
      if (prev.url === undefined) delete process.env.CONFLUENCE_URL;
      else process.env.CONFLUENCE_URL = prev.url;
      if (prev.token === undefined) delete process.env.CONFLUENCE_TOKEN;
      else process.env.CONFLUENCE_TOKEN = prev.token;
      if (prev.readOnly === undefined) delete process.env.CONFLUENCE_READONLY;
      else process.env.CONFLUENCE_READONLY = prev.readOnly;
    }
  });

  test("session.created re-reads values and re-creates the client", async () => {
    const { ctx, added, fire, setValues } = fakeContext({
      values: { CONFLUENCE_URL: "https://one.test", CONFLUENCE_TOKEN: "t1" },
    });
    const seen: Array<Record<string, string>> = [];
    await setup(
      defineConfluencePlugin({
        resolveClient: (values) => {
          seen.push({ ...values });
          return fakeClient().client;
        },
      }),
      ctx,
    );
    await tick();
    await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
    expect(seen).toHaveLength(1);

    setValues({ CONFLUENCE_URL: "https://two.test", CONFLUENCE_TOKEN: "t2" });
    fire();
    await tick();
    await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual({ CONFLUENCE_URL: "https://two.test", CONFLUENCE_TOKEN: "t2" });
  });

  test("cleanup stops the session watch", async () => {
    const { ctx, added, fire } = fakeContext({
      values: { CONFLUENCE_URL: "https://one.test", CONFLUENCE_TOKEN: "t1" },
    });
    const clients: ConfluenceClient[] = [];
    const cleanup = await setup(
      defineConfluencePlugin({
        resolveClient: (values) => {
          void values;
          const { client } = fakeClient();
          clients.push(client);
          return client;
        },
      }),
      ctx,
    );
    await tick();
    await cleanup();
    fire();
    await tick();
    await findTool(added, "confluence_search").execute({ cql: "x" }, callContext());
    expect(clients).toHaveLength(1);
  });

  test("warns when the session watch fails", async () => {
    const { ctx } = fakeContext({ failEvents: true });
    const original = console.warn;
    const warnings: string[] = [];
    console.warn = (message: string) => warnings.push(message);
    try {
      await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
      await tick();
    } finally {
      console.warn = original;
    }
    expect(warnings.some((w) => w.includes("session watch failed"))).toBe(true);
  });

  test("default file adapters read uploads, probe sizes and write downloads atomically", async () => {
    const dir = await mkdtemp(join(tmpdir(), "opencode-confluence-index-"));
    try {
      const input = join(dir, "a.txt");
      const output = join(dir, "out.bin");
      const notAFile = join(dir, "folder");
      await writeFile(input, "hello");
      await mkdir(notAFile);
      let uploaded: UploadFile | undefined;
      const client = {
        config: { baseUrl: "https://x.test", token: "t", readOnly: false },
        json: async (method: string, path: string) => {
          if (method === "GET" && path.endsWith("/child/attachment")) return { results: [] };
          if (method === "GET" && path.endsWith("/content/9")) return { title: "a.txt", _links: { download: "/download/a.txt" } };
          return { ok: true };
        },
        upload: async (_path: string, files: UploadFile[]) => {
          uploaded = files[0];
          return { ok: true };
        },
        download: async () => new Uint8Array([7, 8]),
      } as unknown as ConfluenceClient;
      const { ctx, added, asks } = fakeContext();
      await setup(defineConfluencePlugin({ resolveClient: () => client }), ctx);

      await expect(
        findTool(added, "confluence_upload_attachment").execute({ pageId: "1", filePaths: [notAFile] }, callContext()),
      ).rejects.toThrow(/Not a file/);

      const up = await findTool(added, "confluence_upload_attachment").execute(
        { pageId: "1", filePaths: [input] },
        callContext(),
      );
      expect(up.content).toBeTruthy();
      expect(uploaded?.filename).toBe("a.txt");
      expect(new TextDecoder().decode(uploaded?.data)).toBe("hello");
      expect(asks).toHaveLength(1);

      const down = await findTool(added, "confluence_download_attachment").execute(
        { attachmentId: "9", outPath: output },
        callContext(),
      );
      expect(down.content).toBeTruthy();
      expect([...(await readFile(output))]).toEqual([7, 8]);
      expect((await readdir(dir)).sort()).toEqual(["a.txt", "folder", "out.bin"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a missing configuration surfaces on the first tool call", async () => {
    const { ctx, added } = fakeContext({ rpcError: new Error("no env-loader") });
    const prevUrl = process.env.CONFLUENCE_URL;
    const prevToken = process.env.CONFLUENCE_TOKEN;
    delete process.env.CONFLUENCE_URL;
    delete process.env.CONFLUENCE_TOKEN;
    try {
      await setup(defaultPlugin, ctx);
      await expect(findTool(added, "confluence_search").execute({ cql: "x" }, callContext())).rejects.toThrow(
        /CONFLUENCE_URL/,
      );
    } finally {
      if (prevUrl !== undefined) process.env.CONFLUENCE_URL = prevUrl;
      if (prevToken !== undefined) process.env.CONFLUENCE_TOKEN = prevToken;
    }
  });

  test("registers the status rpc and reports a live configuration", async () => {
    process.env.CONFLUENCE_URL = "https://rpc-status.test/confluence/";
    process.env.CONFLUENCE_TOKEN = "tok";
    process.env.CONFLUENCE_READONLY = "1";
    try {
      const { ctx, state } = fakeContext({
        values: { CONFLUENCE_URL: "https://rpc-status.test/confluence", CONFLUENCE_TOKEN: "tok" },
      });
      await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
      const status = (await state.rpcImpl!.status({})) as any;
      expect(status.configured).toBe(true);
      // The environment wins per key, so everything comes from the env.
      expect(status.source).toBe("env");
      expect(status.baseUrl).toBe("https://rpc-status.test/confluence");
      expect(status.readOnly).toBe(true);
      expect(status.tools).toBe(21);
      expect(status.problems).toEqual([]);
      expect(JSON.stringify(status)).not.toContain("tok");
    } finally {
      delete process.env.CONFLUENCE_URL;
      delete process.env.CONFLUENCE_TOKEN;
      delete process.env.CONFLUENCE_READONLY;
    }
  });

  test("check reports the authenticated user on success", async () => {
    process.env.CONFLUENCE_URL = "https://check.test";
    process.env.CONFLUENCE_TOKEN = "tok";
    try {
      const { ctx, state } = fakeContext();
      const { client, calls } = fakeClient(() => ({ type: "known", username: "abcuser" }));
      await setup(defineConfluencePlugin({ resolveClient: () => client }), ctx);
      const signal = new AbortController().signal;
      const result = (await state.rpcImpl!.check({}, { signal })) as any;
      expect(result).toEqual({ ok: true, username: "abcuser", userType: "known", httpStatus: 200 });
      expect(calls[0].options?.signal).toBe(signal);
    } finally {
      delete process.env.CONFLUENCE_URL;
      delete process.env.CONFLUENCE_TOKEN;
    }
  });

  test("check reports a rejected token as anonymous", async () => {
    process.env.CONFLUENCE_URL = "https://check.test";
    process.env.CONFLUENCE_TOKEN = "bad-tok";
    try {
      const { ctx, state } = fakeContext();
      const { client } = fakeClient(() => ({ type: "anonymous" }));
      await setup(defineConfluencePlugin({ resolveClient: () => client }), ctx);
      const result = (await state.rpcImpl!.check({}, rpcCall())) as any;
      expect(result.ok).toBe(false);
      expect(result.userType).toBe("anonymous");
      expect(result.error).toContain("rejected");
    } finally {
      delete process.env.CONFLUENCE_URL;
      delete process.env.CONFLUENCE_TOKEN;
    }
  });

  test("check maps network and http failures and reports an unconfigured state", async () => {
    const { ctx, state } = fakeContext({ rpcError: new Error("no env-loader") });
    const failing = fakeClient(() => {
      throw new Error("fetch failed");
    });
    await setup(defineConfluencePlugin({ resolveClient: () => failing.client }), ctx);
    delete process.env.CONFLUENCE_URL;
    delete process.env.CONFLUENCE_TOKEN;
    const unconfigured = (await state.rpcImpl!.check({}, rpcCall())) as any;
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.error).toContain("CONFLUENCE_URL");

    process.env.CONFLUENCE_URL = "https://check.test";
    process.env.CONFLUENCE_TOKEN = "tok";
    try {
      const reconfigured = (await state.rpcImpl!.check({}, rpcCall())) as any;
      expect(reconfigured.ok).toBe(false);
      expect(reconfigured.error).toContain("fetch failed");
    } finally {
      delete process.env.CONFLUENCE_URL;
      delete process.env.CONFLUENCE_TOKEN;
    }
  });

  test("status reports invalid configuration without leaking values", async () => {
    process.env.CONFLUENCE_URL = "https://x.test";
    process.env.CONFLUENCE_TOKEN = "tok";
    process.env.CONFLUENCE_MAX_TRANSFER_MB = "-1";
    try {
      const { ctx, state } = fakeContext();
      await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
      const status = (await state.rpcImpl!.status({})) as any;
      expect(status.configured).toBe(true);
      expect(status.problems).toEqual(["CONFLUENCE_MAX_TRANSFER_MB must be a positive number."]);
      expect(status.baseUrl).toBeUndefined();
    } finally {
      delete process.env.CONFLUENCE_URL;
      delete process.env.CONFLUENCE_TOKEN;
      delete process.env.CONFLUENCE_MAX_TRANSFER_MB;
    }
  });

  test("status reports a mixed source when the keys come from different places", async () => {
    process.env.CONFLUENCE_URL = "https://env.test";
    delete process.env.CONFLUENCE_TOKEN;
    try {
      const { ctx, state } = fakeContext({ values: { CONFLUENCE_TOKEN: "loader-tok" } });
      await setup(defineConfluencePlugin({ resolveClient: () => fakeClient().client }), ctx);
      const status = (await state.rpcImpl!.status({})) as any;
      expect(status.configured).toBe(true);
      expect(status.source).toBe("mixed");
      expect(status.baseUrl).toBe("https://env.test");
    } finally {
      delete process.env.CONFLUENCE_URL;
    }
  });

  test("status reports missing values and never leaks them", async () => {
    const prevUrl = process.env.CONFLUENCE_URL;
    const prevToken = process.env.CONFLUENCE_TOKEN;
    delete process.env.CONFLUENCE_URL;
    delete process.env.CONFLUENCE_TOKEN;
    try {
      const { ctx, state } = fakeContext({ rpcError: new Error("no env-loader") });
      await setup(defaultPlugin, ctx);
      const status = (await state.rpcImpl!.status({})) as any;
      expect(status.configured).toBe(false);
      expect(status.source).toBe("missing");
      expect(status.baseUrl).toBeUndefined();
      expect(status.problems).toHaveLength(2);
      expect(JSON.stringify(status)).not.toContain("secret");
    } finally {
      if (prevUrl !== undefined) process.env.CONFLUENCE_URL = prevUrl;
      if (prevToken !== undefined) process.env.CONFLUENCE_TOKEN = prevToken;
    }
  });

  test("status reflects refreshed values after session.created", async () => {
    const { ctx, state, fire } = fakeContext({ values: {} });
    process.env.CONFLUENCE_URL = "https://first.test";
    process.env.CONFLUENCE_TOKEN = "tok";
    try {
      await setup(defaultPlugin, ctx);
      const before = (await state.rpcImpl!.status({})) as any;
      expect(before.baseUrl).toBe("https://first.test");
      expect(before.source).toBe("env");

      // The env values disappear; the loader map takes over on refresh.
      delete process.env.CONFLUENCE_URL;
      state.values = { CONFLUENCE_URL: "https://second.test", CONFLUENCE_TOKEN: "tok" };
      fire();
      await tick();
      const after = (await state.rpcImpl!.status({})) as any;
      expect(after.baseUrl).toBe("https://second.test");
      // The token still comes from the env, the URL now comes from the loader.
      expect(after.source).toBe("mixed");
    } finally {
      delete process.env.CONFLUENCE_URL;
      delete process.env.CONFLUENCE_TOKEN;
    }
  });
});
