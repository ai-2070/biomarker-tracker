// Brain's answers in the Android app: the same request checks as the server's /api/assistant
// (apps/server/http.ts), the same shared question flow (packages/shared/src/brain/question.ts) and the same
// streamed chunks, run in the page with an API model whose requests go through the native side.

import { checkClaimEvidence } from "@bt/shared/brain/claimCheck";
import type { OnEvent } from "@bt/shared/brain/events";
import { fromFallback, shouldFallBack } from "@bt/shared/brain/fallback";
import { type HealthSnapshot, parseSnapshot } from "@bt/shared/brain/healthTools";
import { type AskOptions, type AssistantReply, answerWithModel, type ChatMessage, prepareQuestion, setupQuestion } from "@bt/shared/brain/question";
import { TurnChunks } from "@bt/shared/brain/uistream";
import { MAX_PHOTOS } from "@bt/shared/core/aiProviders";
import { UI_MESSAGE_STREAM_HEADERS, type UIMessageChunk } from "ai";
import { loadKnowledge } from "./host";
import { nativeFetch } from "./native";
import { fallbackReady, PhoneError, readyModel } from "./services";

type Json = Record<string, unknown>;

/** Up to MAX_PHOTOS photos or scanned pages per question: JPEG, PNG or WebP as base64, each under 8 MB. */
function photos(v: unknown): NonNullable<ChatMessage["images"]> {
  if (!Array.isArray(v)) return [];
  if (v.length > MAX_PHOTOS) throw new PhoneError(400, `Send at most ${MAX_PHOTOS} photos or pages with one question.`);
  const out: NonNullable<ChatMessage["images"]> = [];
  for (const i of v) {
    if (typeof i !== "object" || i === null) continue;
    const { mediaType, data } = i as Json;
    if (
      (mediaType === "image/jpeg" || mediaType === "image/png" || mediaType === "image/webp") &&
      typeof data === "string" &&
      data.length < 8_000_000 &&
      /^[A-Za-z0-9+/=]+$/.test(data)
    )
      out.push({ mediaType, data });
  }
  return out;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

/** The question as the server would accept it, or a PhoneError with the server's wording. */
function parseRequest(body: Json): { messages: ChatMessage[]; snapshot: HealthSnapshot; researchOnly: boolean; userText?: string } {
  if (body.scope !== undefined && body.scope !== "research") throw new PhoneError(400, "Unknown assistant scope.");
  if (body.scope === "research") {
    // No snapshot, history or photos for research-only questions, even when sent.
    const raw = Array.isArray(body.messages) ? body.messages : [];
    const latest = raw.filter((m): m is Json => typeof m === "object" && m !== null && (m as Json).role === "user").at(-1);
    const question = text(latest?.content, 20_000)?.trim();
    if (!question) throw new PhoneError(400, "Ask a question.");
    return { messages: [{ role: "user", content: question }], snapshot: { measurements: [], protocols: [], experiments: [], profile: {} }, researchOnly: true };
  }
  const snap = parseSnapshot(body.snapshot);
  if (!snap.ok) throw new PhoneError(400, snap.error);
  if (!Array.isArray(body.messages)) throw new PhoneError(400, "Send a conversation as a list of messages.");
  if (body.messages.length > 30) throw new PhoneError(400, "This conversation is too long. Start a new conversation (at most 30 messages).");
  const messages = body.messages.map((m: unknown): ChatMessage => {
    if (typeof m !== "object" || m === null || Array.isArray(m)) throw new PhoneError(400, "Each message must have a valid role and text.");
    const message = m as Json;
    if ((message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string")
      throw new PhoneError(400, "Each message must have a valid role and text.");
    if (message.content.length > 20_000)
      throw new PhoneError(
        400,
        "Each message must be at most 20,000 characters. Shorten the question or its attached text. If this is an earlier message, start a new conversation.",
      );
    const images = message.role === "user" ? photos(message.images) : [];
    if (!message.content.trim() && images.length === 0) throw new PhoneError(400, "Messages cannot be empty.");
    return { role: message.role, content: message.content, ...(images.length ? { images } : {}) };
  });
  // Photos only with the newest question; earlier ones aren't sent again.
  for (const m of messages.slice(0, -1)) delete m.images;
  if (messages.length === 0 || messages[messages.length - 1]!.role !== "user") throw new PhoneError(400, "Ask a question.");
  const userText = body.userText;
  if (userText !== undefined && (typeof userText !== "string" || !userText.trim() || !messages[messages.length - 1]!.content.startsWith(userText)))
    throw new PhoneError(400, "The typed question does not match the latest message.");
  return { messages, snapshot: snap.snapshot, researchOnly: false, ...(typeof userText === "string" ? { userText } : {}) };
}

/** Brain's ask on the phone, like the server's: the chosen model, then the fallback (eve with OpenRouter). */
export async function phoneAsk(messages: ChatMessage[], snapshot: HealthSnapshot, opts: AskOptions): Promise<AssistantReply> {
  await loadKnowledge();
  const prepared = prepareQuestion(messages, snapshot, { fetchFn: nativeFetch("public"), ...opts });
  if (!prepared.ok) return prepared;
  const q = prepared.q;
  // The switched-on research servers (an audited claim session brings its own tools, as on the desktop).
  const research = q.opts.claimSession ? { tools: {}, servers: [], failed: [] } : await (await import("./mcp")).phoneResearch();
  if (opts.signal?.aborted) return { ok: false, error: "Stopped." };
  const s = setupQuestion(q, research);
  const model = readyModel(`biomarker-tracker-${q.scope}`);
  const reply: AssistantReply = model.ok ? await answerWithModel(q, s, model.ready, research.failed) : { ok: false, error: model.reason };
  // The fallback (the user's request, 2026-12-05): with no desktop connected, eve on this phone with OpenRouter.
  if (!shouldFallBack(reply) || opts.signal?.aborted) return reply;
  const fallback = fallbackReady(`biomarker-tracker-${q.scope}`);
  if (!fallback) return reply;
  opts.onEvent?.({ kind: "status", text: "The chosen model didn't answer. Asking the fallback…" });
  const again = setupQuestion(q, research);
  // eve for ordinary questions; claim checks and photos keep the built-in loop, as on the desktop.
  const answer =
    !again.claim && q.images.length === 0
      ? await (await import("./eve")).answerInEve(q, again, fallback, research.failed)
      : await answerWithModel(q, again, fallback, research.failed);
  return fromFallback(reply.error, answer);
}

function ask(body: Json, signal: AbortSignal, onEvent?: OnEvent): Promise<AssistantReply> {
  const r = parseRequest(body);
  return phoneAsk(r.messages, r.snapshot, {
    signal,
    researchOnly: r.researchOnly,
    ...(r.userText !== undefined ? { userText: r.userText } : {}),
    ...(onEvent ? { onEvent } : {}),
  });
}

/** An on-demand claim evidence check on the phone (public topic only; no profile, chat or files). */
export async function checkClaim(request: unknown, signal: AbortSignal) {
  await loadKnowledge();
  return checkClaimEvidence(request, phoneAsk, { signal, fetchFn: nativeFetch("public") });
}

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** POST /api/assistant: JSON, or a stream of UI message chunks for `Accept: text/event-stream`. */
export async function assistantResponse(request: Request): Promise<Response> {
  let body: Json;
  try {
    body = (await request.json()) as Json;
  } catch {
    return json(400, { error: "The request wasn't valid." });
  }
  const signal = request.signal;
  if (!(request.headers.get("accept") ?? "").includes("text/event-stream")) {
    try {
      return json(200, await ask(body, signal));
    } catch (e) {
      return json(e instanceof PhoneError ? e.status : 500, { error: e instanceof Error ? e.message : "Something went wrong." });
    }
  }
  try {
    parseRequest(body);
  } catch (e) {
    return json(e instanceof PhoneError ? e.status : 400, { error: e instanceof Error ? e.message : "The request wasn't valid." });
  }
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (chunk: UIMessageChunk | "[DONE]") => {
        try {
          controller.enqueue(encoder.encode(`data: ${typeof chunk === "string" ? chunk : JSON.stringify(chunk)}\n\n`));
        } catch {
          /* the page stopped reading */
        }
      };
      const turn = new TurnChunks(write);
      turn.start(`brain-${Date.now().toString(36)}`);
      try {
        turn.finish(await ask(body, signal, (e) => turn.event(e)));
      } catch (e) {
        write({ type: "error", errorText: e instanceof Error ? e.message : "Something went wrong." });
      } finally {
        write("[DONE]");
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, { headers: { ...UI_MESSAGE_STREAM_HEADERS, "cache-control": "no-store" } });
}
