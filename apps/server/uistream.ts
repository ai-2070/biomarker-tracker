// Brain's answers as an AI SDK UI message stream (server-sent events), written straight to node:http, as in
// ai-dashboard. Every engine reports the same events (brain/events.ts); this turns them into UIMessageChunks:
// text as it arrives, each tool call as a dynamic tool with its result, a transient status line, the study
// IDs a tool actually returned (data-studies), and at the end the verified reply (data-reply), which is the
// same envelope the JSON API returns. The page reads it with the SDK's own reader (apps/web/src/app/brain/stream.ts).
import type http from "node:http";
import { TurnChunks } from "@bt/shared/brain/uistream";
import { UI_MESSAGE_STREAM_HEADERS, type UIMessageChunk } from "ai";
import type { BrainEvent } from "./brain/events";

export { TurnChunks } from "@bt/shared/brain/uistream";

export const KEEP_ALIVE_MS = 15_000;

/**
 * Streams one answer. `run` gets an event callback and returns the final reply; closing the request aborts
 * `signal` (the caller wires that), which stops the run and any program it started.
 */
export async function streamAnswer(
  res: http.ServerResponse,
  run: (onEvent: (e: BrainEvent) => void) => Promise<unknown>,
  opts: { keepAliveMs?: number; messageId?: string } = {},
): Promise<void> {
  res.writeHead(200, { ...UI_MESSAGE_STREAM_HEADERS, "cache-control": "no-store" });
  const write = (chunk: UIMessageChunk) => {
    if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };
  const alive = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(": keep-alive\n\n");
  }, opts.keepAliveMs ?? KEEP_ALIVE_MS);
  const turn = new TurnChunks(write);
  turn.start(opts.messageId ?? `brain-${Date.now().toString(36)}`);
  try {
    const reply = await run((e) => turn.event(e));
    turn.finish(reply);
  } catch (e) {
    write({ type: "error", errorText: e instanceof Error ? e.message : "Something went wrong." });
  } finally {
    clearInterval(alive);
    if (!res.destroyed && !res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
}
