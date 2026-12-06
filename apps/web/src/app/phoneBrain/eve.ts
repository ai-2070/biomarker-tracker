// Brain's eve fallback on the phone: eve runs with Bun inside the app (apps/mobile/plugins/ai-access,
// EveHost.kt), and like on the desktop it is a thin shell. Its calls back for the question's rules, tools
// and model arrive here through the native side, and are answered with the shared bridge code
// (packages/shared/src/brain/eve.ts), so keys and the app's checks stay where they are.
import { answerEveBridge, type EveRun, randomId, runEveSession } from "@bt/shared/brain/eve";
import type { Ready } from "@bt/shared/brain/models";
import { type AssistantReply, modelLabel, type Prepared, type Setup } from "@bt/shared/brain/question";
import { newToolRun } from "@bt/shared/brain/toolRuns";
import { setEvePort } from "./eveRoute";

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

const runs = new Map<string, EveRun>();
let listening: Promise<unknown> | undefined;

/** One call from eve: answered in order; stream lines are sent in small batches. */
async function serve(m: { id: string; path: string; body: string }): Promise<void> {
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(m.body) as Record<string, unknown>;
  } catch {
    /* answered as a question that has ended */
  }
  const controller = new AbortController();
  let closed = false;
  let chain: Promise<void> = Promise.resolve();
  const reply = (args: { status?: number; contentType?: string; text?: string; end?: boolean }): Promise<void> =>
    (chain = chain.then(() =>
      closed
        ? undefined
        : core()
            .invoke<unknown>("plugin:ai-access|bridge_reply", { id: m.id, ...args })
            .then(() => undefined)
            .catch(() => {
              closed = true;
              controller.abort();
            }),
    ));
  let buffer = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    if (buffer) {
      const text = buffer;
      buffer = "";
      void reply({ text });
    }
  };
  const run = typeof body.run === "string" ? runs.get(body.run) : undefined;
  await answerEveBridge(run, m.path, body, {
    json: (status, value) => reply({ status, contentType: "application/json", text: JSON.stringify(value), end: true }),
    start: () => reply({ status: 200, contentType: "application/x-ndjson" }),
    line: (text) => {
      buffer += text;
      if (buffer.length > 8192) flush();
      else timer ??= setTimeout(flush, 25);
    },
    end: () => {
      if (timer) clearTimeout(timer);
      flush();
      return reply({ end: true });
    },
    closed: () => closed,
    signal: controller.signal,
  });
  await chain;
}

function listen(): Promise<unknown> {
  listening ??= (async () => {
    const { Channel, invoke } = core();
    const channel = new Channel<{ id: string; path: string; body: string }>();
    channel.onmessage = (m) => void serve(m);
    await invoke("plugin:ai-access|bridge_listen", { onRequest: channel });
  })().catch((e: unknown) => {
    listening = undefined;
    throw e;
  });
  return listening;
}

/** The question answered by eve on this phone. */
export async function answerInEve(q: Prepared, s: Setup, ready: Ready, failedServers: { name: string; error: string }[] = []): Promise<AssistantReply> {
  const run: EveRun = {
    id: randomId().slice(0, 48),
    tools: newToolRun(s.tools, q.opts.onEvent),
    parts: s.parts,
    history: q.messages.slice(0, -1).map((m, i) => ({ id: `m${i}`, role: m.role, text: m.content })),
    ready,
    key: s.key,
  };
  runs.set(run.id, run);
  try {
    return await runEveSession({
      run,
      question: q.messages.at(-1)?.content ?? "",
      connect: async () => {
        await listen();
        const { port } = await core().invoke<{ port: number }>("plugin:ai-access|start_eve");
        setEvePort(port);
        // The native side replaces this with eve's own token.
        return { baseUrl: `http://127.0.0.1:${port}`, bearer: "kept-by-the-app" };
      },
      modelLabel: modelLabel(ready),
      failedServers,
      signal: s.signal,
      ...(q.opts.signal ? { userSignal: q.opts.signal } : {}),
      ...(q.opts.onEvent ? { onEvent: q.opts.onEvent } : {}),
    });
  } finally {
    runs.delete(run.id);
  }
}
