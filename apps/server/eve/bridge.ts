// What the eve runtime calls back to (apps/eve/agent/lib/bridge.ts), at /eve-bridge/* on the main server:
// the question's rules, earlier conversation and tools, each tool call, and every model call. Only the eve
// runtime this server started can call it (a token made at each start); a question's run id works only
// while that question is being answered. The answers themselves are shared with the Android app
// (packages/shared/src/brain/eve.ts); this checks the caller and writes them to node:http.
import crypto from "node:crypto";
import type http from "node:http";
import { answerEveBridge, type EveRun, randomId } from "@bt/shared/brain/eve";
import { newToolRun } from "@bt/shared/brain/toolRuns";
import type { ToolSet } from "ai";
import type { OnEvent } from "../brain/events";
import type { PromptParts } from "../brain/prompt";
import type { Ready } from "../models";

export { contextWindow, decodeOptions, type EveRun, errorJson, withCache } from "@bt/shared/brain/eve";

const runs = new Map<string, EveRun>();
let bridgeToken = "";

/** A new token for a new eve runtime; earlier runtimes can no longer call. */
export function newBridgeToken(): string {
  bridgeToken = crypto.randomBytes(32).toString("hex");
  return bridgeToken;
}

export function openEveRun(o: { tools: ToolSet; parts: PromptParts; history: EveRun["history"]; ready: Ready; key: string; onEvent?: OnEvent }): EveRun {
  const run: EveRun = { id: randomId().slice(0, 48), tools: newToolRun(o.tools, o.onEvent), parts: o.parts, history: o.history, ready: o.ready, key: o.key };
  runs.set(run.id, run);
  return run;
}

export function closeEveRun(run: EveRun): void {
  runs.delete(run.id);
}

const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Handles /eve-bridge/*. The caller has already checked the Host header; body is the parsed JSON. */
export async function handleEveBridge(req: http.IncomingMessage, res: http.ServerResponse, url: URL, body: Record<string, unknown>): Promise<void> {
  const send = (status: number, value: unknown): void =>
    void res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(value));
  const supplied = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
  if (req.method !== "POST" || !bridgeToken || !supplied || !same(supplied, bridgeToken)) return send(403, { error: "Not allowed." });
  if (!url.pathname.startsWith("/eve-bridge/")) return send(404, { error: "Not found." });
  const run = typeof body.run === "string" ? runs.get(body.run) : undefined;
  const controller = new AbortController();
  const stop = () => controller.abort();
  res.once("close", stop);
  try {
    await answerEveBridge(run, url.pathname, body, {
      json: (status, value) => {
        if (!res.headersSent) send(status, value);
      },
      start: () => void res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" }),
      line: (text) => void res.write(text),
      end: () => void res.end(),
      closed: () => res.destroyed,
      signal: controller.signal,
    });
  } finally {
    res.off("close", stop);
  }
}
