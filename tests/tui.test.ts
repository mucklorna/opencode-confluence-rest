import { describe, expect, test } from "bun:test";
import tuiDefault, { formatStatus } from "../src/tui.ts";
import { formatCheck } from "../src/tui.ts";
import type { ConfluenceStatus } from "../src/rpc.ts";

/** Fake TUI context: captures the keymap layer and dialog messages. */
function fakeTuiContext(status?: ConfluenceStatus, rpcError?: unknown, checkResult?: unknown) {
  const dialogs: Array<{ title: string; message: string }> = [];
  const layers: unknown[] = [];
  const client = {
    rpc: () => ({
      status: async () => {
        if (rpcError !== undefined) throw rpcError;
        return status;
      },
      check: async () => {
        if (rpcError !== undefined) throw rpcError;
        return checkResult;
      },
    }),
  };
  const ctx = {
    client,
    keymap: {
      layer: (factory: () => unknown) => {
        layers.push(factory());
      },
    },
    ui: {
      dialog: {
        alert: async (input: { title: string; message: string }) => {
          dialogs.push(input);
        },
      },
    },
  };
  return { ctx, dialogs, layers };
}

const runCommand = async (context: { layers: unknown[] }, id: string) => {
  const layer = context.layers.at(-1) as { commands: Array<{ id: string; run: () => Promise<void> }> };
  const command = layer.commands.find((c) => c.id === id);
  if (!command) throw new Error(`the ${id} command was not registered`);
  await command.run();
};

const sample: ConfluenceStatus = {
  configured: true,
  source: "env",
  baseUrl: "https://x.test",
  readOnly: false,
  tools: 21,
  problems: [],
};

describe("tui part", () => {
  test("registers the /confluence commands in a global layer", () => {
    const { ctx, layers } = fakeTuiContext(sample);
    tuiDefault.setup(ctx as never);
    expect(layers).toHaveLength(1);
    const layer = layers[0] as unknown as { mode: string; commands: Array<{ id: string; title: string }> };
    expect(layer.mode).toBe("global");
    expect(layer.commands.map((c) => c.id).sort()).toEqual(["confluence.check", "confluence.status"]);
    expect(layer.commands[0].title).toContain("Confluence");
  });

  test("the status command shows the names-only dialog", async () => {
    const { ctx, dialogs, layers } = fakeTuiContext(sample);
    tuiDefault.setup(ctx as never);
    await runCommand({ layers }, "confluence.status");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].title).toBe("Confluence");
    expect(dialogs[0].message).toContain("Instance: https://x.test");
    expect(dialogs[0].message).not.toContain("token");
  });

  test("the check command reports a successful connection", async () => {
    const check = { ok: true, username: "akonovalov", userType: "known", httpStatus: 200 };
    const { ctx, dialogs, layers } = fakeTuiContext(sample, undefined, check);
    tuiDefault.setup(ctx as never);
    await runCommand({ layers }, "confluence.check");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].title).toBe("Confluence check");
    expect(dialogs[0].message).toContain("Reachable: yes (HTTP 200)");
    expect(dialogs[0].message).toContain("User: akonovalov");
    expect(dialogs[0].message).not.toContain("Bearer");
  });

  test("the check command explains when nothing is configured", async () => {
    const unconfigured: ConfluenceStatus = { ...sample, configured: false, baseUrl: undefined };
    const { ctx, dialogs, layers } = fakeTuiContext(unconfigured, undefined, { ok: false, error: "never" });
    tuiDefault.setup(ctx as never);
    await runCommand({ layers }, "confluence.check");
    expect(dialogs[0].message).toContain("nothing to check");
  });

  test("the check command explains when the server part is missing", async () => {
    const { ctx, dialogs, layers } = fakeTuiContext(undefined);
    tuiDefault.setup(ctx as never);
    await runCommand({ layers }, "confluence.check");
    expect(dialogs[0].title).toBe("Confluence check");
    expect(dialogs[0].message).toContain("server part is not active");
  });

  test("the check command renders rpc failures of any shape", async () => {
    const plain = fakeTuiContext(undefined, { _tag: "RpcError", message: "boom" });
    tuiDefault.setup(plain.ctx as never);
    await runCommand(plain, "confluence.check");

    const thrown = fakeTuiContext(undefined, new Error("no connection"));
    tuiDefault.setup(thrown.ctx as never);
    await runCommand(thrown, "confluence.check");

    const weird = fakeTuiContext(undefined, 42);
    tuiDefault.setup(weird.ctx as never);
    await runCommand(weird, "confluence.check");
    expect(plain.dialogs[0].message).toContain("RpcError: boom");
    expect(thrown.dialogs[0].message).toContain("no connection");
    expect(weird.dialogs[0].message).toContain("42");
  });

  test("the command explains when the server part is missing", async () => {
    const { ctx, dialogs, layers } = fakeTuiContext(undefined);
    tuiDefault.setup(ctx as never);
    await runCommand({ layers }, "confluence.status");
    expect(dialogs[0].message).toContain("server part is not active");
  });

  test("the command renders rpc failures of any shape", async () => {
    const plain = fakeTuiContext(undefined, { _tag: "RpcError", message: "boom" });
    tuiDefault.setup(plain.ctx as never);
    await runCommand(plain, "confluence.status");

    const thrown = fakeTuiContext(undefined, new Error("no connection"));
    tuiDefault.setup(thrown.ctx as never);
    await runCommand(thrown, "confluence.status");

    const weird = fakeTuiContext(undefined, 42);
    tuiDefault.setup(weird.ctx as never);
    await runCommand(weird, "confluence.status");
    expect(plain.dialogs[0].message).toContain("RpcError: boom");
    expect(thrown.dialogs[0].message).toContain("no connection");
    expect(weird.dialogs[0].message).toContain("42");
  });
});
