// Brain's questions answered in eve, the parts the local server and the Android app share. eve is a thin
// shell: it gets the question's rules, earlier conversation and tools, and makes every model call, through a
// bridge back to the host (the server's /eve-bridge, or the Android app's native listener answered by the
// page). This file answers those bridge calls and runs one eve session; starting eve is the host's business.
import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4Prompt } from "@ai-sdk/provider";
import { Client } from "eve/client";
import type { ProviderId } from "../core/aiProviders";
import { mergeProviderOptions } from "./cache";
import type { OnEvent } from "./events";
import type { Ready } from "./models";
import type { PromptParts } from "./prompt";
import type { AssistantReply } from "./question";
import { callTool, type ToolRun, toolInfo } from "./toolRuns";

export interface EveRun {
  /** Sent to eve as x-bt-run; dies with the question. */
  id: string;
  tools: ToolRun;
  parts: PromptParts;
  history: { id: string; role: "user" | "assistant"; text: string }[];
  ready: Ready;
  key: string;
}

/** A random hex id (32 bytes) for a run or a token. */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The model's context window eve plans compaction for. Conservative where the model isn't known. */
export function contextWindow(provider: ProviderId): number {
  if (provider === "anthropic") return 200_000;
  if (provider === "ollama" || provider === "lmstudio" || provider === "custom") return 32_000;
  return 128_000;
}

const EPHEMERAL = { anthropic: { cacheControl: { type: "ephemeral" } } } as const;

/**
 * The same prompt-cache layout as the built-in loop (cache.ts), applied to the prompt eve built: Anthropic
 * cache points after the stable rules and on the newest message; OpenAI's stable key.
 */
export function withCache(
  provider: ProviderId,
  options: LanguageModelV4CallOptions,
  stable: string,
  key: string,
  own: Ready["providerOptions"],
): LanguageModelV4CallOptions {
  let prompt: LanguageModelV4Prompt = options.prompt;
  if (provider === "anthropic" && prompt.length) {
    const rules = prompt.findIndex((m) => m.role === "system" && m.content === stable);
    prompt = prompt.map((m, i) =>
      i === rules || i === prompt.length - 1 ? ({ ...m, providerOptions: { ...m.providerOptions, ...EPHEMERAL } } as typeof m) : m,
    );
  }
  const cache: Ready["providerOptions"] = provider === "openai" ? { openai: { promptCacheKey: key } } : {};
  return {
    ...options,
    prompt,
    providerOptions: mergeProviderOptions(
      mergeProviderOptions((options.providerOptions ?? {}) as Ready["providerOptions"], own),
      cache,
    ) as LanguageModelV4CallOptions["providerOptions"],
  };
}

function fromBase64(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Binary file data comes as { $bytes: base64 }. */
export function decodeOptions(raw: unknown): LanguageModelV4CallOptions {
  return JSON.parse(JSON.stringify(raw), (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value) && typeof (value as { $bytes?: unknown }).$bytes === "string" && Object.keys(value).length === 1
      ? fromBase64((value as { $bytes: string }).$bytes)
      : value,
  ) as LanguageModelV4CallOptions;
}

export function errorJson(e: unknown): { message: string; statusCode?: number; isRetryable?: boolean } {
  const any = e as { message?: unknown; statusCode?: unknown; isRetryable?: unknown };
  return {
    message: typeof any?.message === "string" ? any.message.replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]").slice(0, 500) : "The model call failed.",
    ...(typeof any?.statusCode === "number" ? { statusCode: any.statusCode } : {}),
    ...(typeof any?.isRetryable === "boolean" ? { isRetryable: any.isRetryable } : {}),
  };
}

/** How the host writes a bridge answer: whole JSON, or a 200 stream of JSON lines (model calls). */
export interface BridgeOut {
  json(status: number, value: unknown): Promise<void> | void;
  start(): Promise<void> | void;
  line(text: string): Promise<void> | void;
  end(): Promise<void> | void;
  /** True once eve hung up. */
  closed(): boolean;
  /** Aborted when eve hangs up (stops the model call). */
  signal: AbortSignal;
}

/** Answers one bridge call (`configuration`, `history`, `tool`, `model`; the path's last part names it). */
export async function answerEveBridge(run: EveRun | undefined, path: string, body: Record<string, unknown>, out: BridgeOut): Promise<void> {
  if (!run) return out.json(404, { error: "This Brain question has ended." });
  switch (path.replace(/^.*\//, "")) {
    case "configuration": {
      const tools = await toolInfo(run.tools.tools);
      return out.json(200, {
        stable: run.parts.stable,
        request: run.parts.request,
        modelId: run.ready.choice.model || "default",
        contextWindow: contextWindow(run.ready.choice.provider),
        tools,
      });
    }
    case "history":
      return out.json(200, { history: run.history });
    case "tool": {
      if (typeof body.name !== "string") return out.json(400, { error: "Name the tool." });
      const input = typeof body.input === "object" && body.input !== null && !Array.isArray(body.input) ? (body.input as Record<string, unknown>) : {};
      return out.json(200, await callTool(run.tools, body.name, input));
    }
    case "model": {
      const model = run.ready.model as LanguageModelV4;
      let started = false;
      try {
        const options = {
          ...withCache(run.ready.choice.provider, decodeOptions(body.options), run.parts.stable, run.key, run.ready.providerOptions),
          abortSignal: out.signal,
        };
        if (body.mode === "generate") return out.json(200, { result: await model.doGenerate(options) });
        const { stream } = await model.doStream(options);
        await out.start();
        started = true;
        for await (const part of stream as unknown as AsyncIterable<Record<string, unknown>>) {
          if (out.closed()) break;
          await out.line(`${JSON.stringify(part.type === "error" ? { type: "error", error: errorJson(part.error) } : part)}\n`);
        }
        if (!out.closed()) await out.end();
      } catch (e) {
        if (!started) await out.json(502, { error: errorJson(e) });
        else if (!out.closed()) {
          await out.line(`${JSON.stringify({ type: "error", error: errorJson(e) })}\n`);
          await out.end();
        }
      }
      return;
    }
    default:
      return out.json(404, { error: "Not found." });
  }
}

type Fact = { type: string; data?: Record<string, unknown> };

/** What one stream event means for the answer. */
export function readEveEvent(
  event: Fact,
  state: { reply: Map<string, string>; replyIds?: string[]; outcome?: string; error?: string; truncated?: boolean },
  onEvent: OnEvent,
): void {
  const data = event.data ?? {};
  switch (event.type) {
    case "content.delta":
      if (typeof data.delta === "string" && data.delta) onEvent({ kind: "text", text: data.delta });
      return;
    case "content.completed":
      if (data.kind === "text" && data.phase === "reply" && typeof data.partId === "string" && typeof data.value === "string")
        state.reply.set(data.partId, data.value);
      return;
    case "model.started":
      onEvent({ kind: "status", text: "Thinking…" });
      return;
    case "model.settled":
      if (data.finishReason === "length") state.truncated = true;
      return;
    case "turn.settled":
      state.outcome = typeof data.outcome === "string" ? data.outcome : "failed";
      if (Array.isArray(data.reply)) state.replyIds = data.reply.filter((id): id is string => typeof id === "string");
      if (state.outcome !== "completed")
        state.error ??=
          typeof (data.error as { message?: unknown } | undefined)?.message === "string" ? (data.error as { message: string }).message : undefined;
      return;
    case "delivery.settled":
      if (data.outcome === "failed" || data.outcome === "refused") {
        state.outcome ??= "failed";
        state.error ??= typeof data.reason === "string" ? data.reason : "eve couldn't take the question.";
      }
      return;
  }
}

/**
 * One question in one eve session: started by `connect` (the host starts eve and says where it is), the
 * earlier conversation imported as history, the session ended afterwards so eve deletes its run data.
 */
export async function runEveSession(o: {
  run: EveRun;
  question: string;
  connect: (signal: AbortSignal) => Promise<{ baseUrl: string; bearer: string }>;
  modelLabel: string;
  failedServers: { name: string; error: string }[];
  signal: AbortSignal;
  userSignal?: AbortSignal;
  onEvent?: OnEvent;
}): Promise<AssistantReply> {
  const onEvent = o.onEvent ?? (() => {});
  let session: { cancel(options?: { signal?: AbortSignal }): Promise<unknown>; end(options?: { signal?: AbortSignal }): Promise<unknown> } | undefined;
  try {
    onEvent({ kind: "status", text: "Starting eve…" });
    const host = await o.connect(o.signal);
    const client = new Client({ baseUrl: host.baseUrl, auth: { bearer: host.bearer }, headers: { "x-bt-run": o.run.id } });
    const created = await client.sessions.create({ message: o.question, signal: o.signal, headers: { "x-bt-run": o.run.id } });
    session = created.session as unknown as typeof session;
    const state: Parameters<typeof readEveEvent>[1] = { reply: new Map() };
    for await (const event of created.delivery.stream({ signal: o.signal })) {
      readEveEvent(event as unknown as Fact, state, onEvent);
      if (state.outcome) break;
    }
    if (o.signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    if (state.outcome !== "completed") return { ok: false, error: state.error ? `eve: ${state.error}`.slice(0, 600) : "eve stopped without an answer." };
    const text = (state.replyIds ?? [...state.reply.keys()])
      .map((id) => state.reply.get(id) ?? "")
      .filter(Boolean)
      .join("\n\n");
    return {
      ok: true,
      text,
      model: `${o.modelLabel} · eve`,
      steps: o.run.tools.steps,
      studyIds: [...o.run.tools.ids],
      truncated: state.truncated ?? false,
      failedServers: o.failedServers,
    };
  } catch (e) {
    if (o.userSignal?.aborted) return { ok: false, error: "Stopped." };
    if (o.signal.aborted) return { ok: false, error: "eve took too long to answer (the limit is 10 minutes)." };
    return { ok: false, error: `eve: ${e instanceof Error ? e.message : String(e)}`.slice(0, 600) };
  } finally {
    // A stopped question is cancelled; every session ends, so eve deletes its run data.
    const cleanup = AbortSignal.timeout(10_000);
    if (session) {
      if (o.signal.aborted) await session.cancel({ signal: cleanup }).catch(() => {});
      await session.end({ signal: cleanup }).catch(() => {});
    }
  }
}
