import { describe, expect, test } from "bun:test";
import tuiDefault, { formatStatus } from "../src/tui.ts";
import type { ConfluenceStatus } from "../src/rpc.ts";

/** Fake TUI context: captures the keymap layer and dialog messages. */
function fakeTuiContext(status?: ConfluenceStatus, rpcError?: unknown) {
  const dialogs: Array<{ title: string; message: string }> = [];
  const layers: unknown[] = [];
  const client = {
    rpc: () => ({
      status: async () => {
        if (rpcError !== undefined) throw rpcError;
        return status;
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

const runCommand = async (context: { layers: unknown[] }) => {
  const layer = context.layers.at(-1) as { commands: Array<{ id: string; run: () => Promise<void> }> };
  const command = layer.commands.find((c) => c.id === "confluence.status");
  if (!command) throw new Error("the /confluence command was not registered");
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
  test("registers the /confluence command in a global layer", () => {
    const { ctx, layers } = fakeTuiContext(sample);
    tuiDefault.setup(ctx as never);
    expect(layers).toHaveLength(1);
    const layer = layers[0] as unknown as { mode: string; commands: Array<{ id: string; title: string }> };
    expect(layer.mode).toBe("global");
    expect(layer.commands).toHaveLength(1);
    expect(layer.commands[0].id).toBe("confluence.status");
    expect(layer.commands[0].title).toContain("Confluence");
  });

  test("the command shows the names-only status dialog", async () => {
    const { ctx, dialogs, layers } = fakeTuiContext(sample);
    tuiDefault.setup(ctx as never);
    await runCommand({ layers });
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].title).toBe("Confluence");
    expect(dialogs[0].message).toContain("Instance: https://x.test");
    expect(dialogs[0].message).not.toContain("token");
  });

  test("the command explains when the server part is missing", async () => {
    const { ctx, dialogs, layers } = fakeTuiContext(undefined);
    tuiDefault.setup(ctx as never);
    await runCommand({ layers });
    expect(dialogs[0].message).toContain("server part is not active");
  });

  test("the command renders rpc failures of any shape", async () => {
    const plain = fakeTuiContext(undefined, { _tag: "RpcError", message: "boom" });
    tuiDefault.setup(plain.ctx as never);
    await runCommand(plain);

    const thrown = fakeTuiContext(undefined, new Error("no connection"));
    tuiDefault.setup(thrown.ctx as never);
    await runCommand(thrown);

    const weird = fakeTuiContext(undefined, 42);
    tuiDefault.setup(weird.ctx as never);
    await runCommand(weird);
    expect(plain.dialogs[0].message).toContain("RpcError: boom");
    expect(thrown.dialogs[0].message).toContain("no connection");
    expect(weird.dialogs[0].message).toContain("42");
  });
});
