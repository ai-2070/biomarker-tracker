// Research servers (MCP) in the Android app (the user's request, 2026-12-06): the same ready-made servers
// as the desktop (packages/shared/src/core/mcpPresets.ts), installed and run on the phone with Bun by the
// native side (McpHost.kt). The page is the MCP client: each server's messages travel through a Tauri
// channel. Brain gets their tools behind the same two tools as on the desktop (research_tools,
// use_research_tool). Custom servers (any command) stay desktop-only.

import { createMCPClient, type JSONRPCMessage, type MCPTransport } from "@ai-sdk/mcp";
import type { McpServerConfig, McpServerListing } from "@bt/shared/api/types";
import { researchTools } from "@bt/shared/brain/researchTools";
import { MCP_PRESETS, type McpPreset, mcpPreset, presetArgs } from "@bt/shared/core/mcpPresets";
import type { ToolSet } from "ai";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
interface TauriCore {
  invoke: Invoke;
  Channel: new <T>() => { onmessage: (message: T) => void };
}
const core = (): TauriCore => {
  const c = (globalThis as { __TAURI__?: { core?: TauriCore } }).__TAURI__?.core;
  if (!c) throw new Error("This only works in the Android app.");
  return c;
};
const call = <T>(cmd: string, args?: Record<string, unknown>) => core().invoke<T>(`plugin:ai-access|${cmd}`, args);

/** How long a question waits for a server that is still starting (the first start installs it). */
const START_WAIT_MS = 45_000;

// Settings: which presets are added and switched on, and their plain (not secret) settings.

interface PhoneServer {
  id: string;
  presetId: string;
  name: string;
  enabled: boolean;
  env: Record<string, string>;
}
const KEY = "bt:mcp-servers";

function saved(): { servers: PhoneServer[]; seeded: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { servers?: PhoneServer[]; seeded?: boolean } | null;
    const servers = (v?.servers ?? []).filter((s) => typeof s?.id === "string" && !!mcpPreset(s.presetId));
    return { servers, seeded: v?.seeded === true };
  } catch {
    return { servers: [], seeded: false };
  }
}
function save(change: (s: { servers: PhoneServer[]; seeded: boolean }) => void): void {
  const s = saved();
  change(s);
  localStorage.setItem(KEY, JSON.stringify(s));
}

/**
 * First use: every ready-made server is added, switched off. Unlike the desktop (where npx downloads them
 * as needed), each one installs on the phone when switched on, so the person chooses what to download.
 */
function seeded(): PhoneServer[] {
  if (!saved().seeded)
    save((s) => {
      for (const p of MCP_PRESETS)
        if (!s.servers.some((x) => x.presetId === p.id)) s.servers.push({ id: p.id, presetId: p.id, name: p.name, enabled: false, env: {} });
      s.seeded = true;
    });
  return saved().servers;
}

// One connection per running server.

type McpClient = Awaited<ReturnType<typeof createMCPClient>>;
interface Live {
  client: McpClient;
  tools: ToolSet;
}
const live = new Map<string, Promise<Live>>();
const lastError = new Map<string, string>();
const status = new Map<string, string>();

/** MCP over the native side: each line the server writes arrives as a message; each message we send is one line. */
class NativeStdio implements MCPTransport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;
  /** Set when the server stopped (or couldn't install or start): sending is pointless then. */
  private ended: Error | undefined;
  constructor(
    private readonly server: PhoneServer,
    private readonly preset: McpPreset,
  ) {}

  async start(): Promise<void> {
    const { Channel } = core();
    const channel = new Channel<{ type: "message"; line: string } | { type: "status"; text: string } | { type: "exit"; code: number; error: string }>();
    channel.onmessage = (m) => {
      if (m.type === "status") status.set(this.server.id, m.text);
      else if (m.type === "message") {
        try {
          this.onmessage?.(JSON.parse(m.line) as JSONRPCMessage);
        } catch {
          /* a log line, not a message */
        }
      } else {
        status.delete(this.server.id);
        const error = new Error(m.error ? `It stopped: ${m.error}` : "It stopped.");
        this.ended = error;
        this.onerror?.(error);
        this.onclose?.();
      }
    };
    const [pkg, version] = [this.preset.package, this.preset.version];
    await call("mcp_start", { id: this.server.id, pkg, version, env: { ...(this.preset.fixedEnv ?? {}), ...this.server.env }, onMessage: channel });
  }

  async send(message: JSONRPCMessage): Promise<void> {
    // While it installs, the native side isn't running it yet: wait and try again (as long as a question waits).
    for (let i = 0; ; i++) {
      if (this.ended) throw this.ended;
      try {
        await call("mcp_send", { id: this.server.id, line: JSON.stringify(message) });
        status.delete(this.server.id);
        return;
      } catch (e) {
        if (i >= 600) throw e instanceof Error ? e : new Error(String(e));
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  async close(): Promise<void> {
    await call("mcp_stop", { id: this.server.id }).catch(() => undefined);
  }
}

async function connect(server: PhoneServer): Promise<Live> {
  const preset = mcpPreset(server.presetId);
  if (!preset) throw new Error("Unknown ready-made server.");
  const transport = new NativeStdio(server, preset);
  let client: McpClient | undefined;
  try {
    client = await createMCPClient({ transport });
    return { client, tools: await client.tools() };
  } catch (e) {
    await client?.close().catch(() => undefined);
    await transport.close();
    throw e;
  }
}

function liveFor(server: PhoneServer): Promise<Live> {
  let p = live.get(server.id);
  if (!p) {
    const started: Promise<Live> = connect(server).then(
      (l) => {
        lastError.delete(server.id);
        return l;
      },
      (e: unknown) => {
        if (live.get(server.id) === started) {
          live.delete(server.id);
          lastError.set(server.id, e instanceof Error ? e.message : String(e));
        }
        throw e;
      },
    );
    live.set(server.id, started);
    p = started;
  }
  return p;
}

async function stop(id: string): Promise<void> {
  const p = live.get(id);
  live.delete(id);
  await p?.then((l) => l.client.close()).catch(() => undefined);
  await call("mcp_stop", { id }).catch(() => undefined);
}

/** Tools of every switched-on server for one question; a server still installing or starting after waitMs is reported. */
export async function phoneResearch(waitMs = START_WAIT_MS): Promise<{
  tools: ToolSet;
  servers: { id: string; name: string; about: string }[];
  failed: { name: string; error: string }[];
}> {
  const byServer = new Map<string, ToolSet>();
  const servers: { id: string; name: string; about: string }[] = [];
  const failed: { name: string; error: string }[] = [];
  await Promise.all(
    seeded()
      .filter((s) => s.enabled)
      .map(async (s) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const slow = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("still starting (the first start installs it); it will be ready for a later question")), waitMs);
        });
        try {
          const l = await Promise.race([liveFor(s), slow]);
          byServer.set(s.id, l.tools);
          servers.push({ id: s.id, name: s.name, about: mcpPreset(s.presetId)?.description ?? "" });
        } catch (e) {
          failed.push({ name: s.name, error: e instanceof Error ? e.message : String(e) });
        } finally {
          clearTimeout(timer);
        }
      }),
  );
  servers.sort((a, b) => a.id.localeCompare(b.id));
  return { tools: byServer.size ? researchTools(byServer) : {}, servers, failed };
}

// What Settings → MCP servers and Brain's menu show and change (the tRPC mcp.* calls, services.ts).

export async function listServers(): Promise<McpServerListing[]> {
  return Promise.all(
    seeded().map(async (s) => {
      const preset = mcpPreset(s.presetId)!;
      const names = await call<{ names: string[] }>("mcp_secret_names", { id: s.id }).then(
        (r) => r.names,
        () => [],
      );
      const err = lastError.get(s.id);
      const note = status.get(s.id);
      return {
        id: s.id,
        name: s.name,
        presetId: s.presetId,
        command: "bun",
        args: presetArgs(preset),
        enabled: s.enabled,
        running: live.has(s.id),
        ...(err ? { error: err } : note ? { error: note } : {}),
        secretsSet: names,
        env: s.env,
      };
    }),
  );
}

export function addPreset(presetId: string): McpServerConfig {
  const p = mcpPreset(presetId);
  if (!p) throw new Error("Unknown ready-made server.");
  if (seeded().some((s) => s.presetId === presetId)) throw new Error(`${p.name} is already added.`);
  const server: PhoneServer = { id: p.id, presetId: p.id, name: p.name, enabled: true, env: {} };
  save((s) => s.servers.push(server));
  return { ...server, command: "bun", args: presetArgs(p) };
}

export async function updateServer(id: string, patch: { enabled?: boolean; env?: Record<string, string | null> }): Promise<void> {
  const server = seeded().find((s) => s.id === id);
  if (!server) throw new Error("No such server.");
  const preset = mcpPreset(server.presetId)!;
  if (patch.env) {
    const secret = new Set(preset.env.filter((e) => e.secret).map((e) => e.name));
    for (const [k, v] of Object.entries(patch.env)) {
      if (!/^[A-Z_][A-Z0-9_]*$/i.test(k)) throw new Error(`"${k}" isn't a valid setting name.`);
      if (secret.has(k)) await call("mcp_set_secret", { id, name: k, value: v ?? null });
      else
        save((s) => {
          const c = s.servers.find((x) => x.id === id)!;
          if (v === null || v === "") delete c.env[k];
          else c.env[k] = v;
        });
    }
  }
  if (patch.enabled !== undefined) save((s) => (s.servers.find((x) => x.id === id)!.enabled = patch.enabled!));
  await stop(id); // new settings take effect on the next start
}

export async function removeServer(id: string): Promise<void> {
  save((s) => (s.servers = s.servers.filter((x) => x.id !== id)));
  await stop(id);
  await call("mcp_remove", { id }).catch(() => undefined);
  lastError.delete(id);
}

/** Start a server and list its tools (the Test button); the first time, this installs it. */
export async function testServer(id: string): Promise<{ tools: { name: string; description: string }[] }> {
  const server = seeded().find((s) => s.id === id);
  if (!server) throw new Error("No such server.");
  await stop(id);
  const l = await liveFor(server);
  return { tools: Object.entries(l.tools).map(([name, t]) => ({ name, description: typeof t.description === "string" ? t.description.slice(0, 200) : "" })) };
}
