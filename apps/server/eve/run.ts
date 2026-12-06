// One question answered in eve (opt-in engine for API-key and local models, and the OpenRouter fallback).
// The session lives for this question only: the earlier conversation is imported as history (the page's
// conversation stays the source), the rules, tools and model come from the main server through the bridge,
// and the session is ended afterwards so eve deletes its run data (retention 0). No step limit; the
// 10-minute limit is `signal`. The session itself is shared with the Android app (packages/shared/src/brain/eve.ts).

import { runEveSession } from "@bt/shared/brain/eve";
import type { ToolSet } from "ai";
import type { AssistantReply, ChatMessage } from "../brain/ask";
import type { OnEvent } from "../brain/events";
import type { PromptParts } from "../brain/prompt";
import type { Ready } from "../models";
import { closeEveRun, openEveRun } from "./bridge";
import { eveHost } from "./host";

export { readEveEvent } from "@bt/shared/brain/eve";

export async function runEveQuestion(o: {
  ready: Ready;
  parts: PromptParts;
  messages: ChatMessage[];
  tools: ToolSet;
  key: string;
  modelLabel: string;
  failedServers: { name: string; error: string }[];
  signal: AbortSignal;
  userSignal?: AbortSignal;
  onEvent?: OnEvent;
}): Promise<AssistantReply> {
  const question = o.messages.at(-1)?.content ?? "";
  const history = o.messages.slice(0, -1).map((m, i) => ({ id: `m${i}`, role: m.role, text: m.content }));
  const run = openEveRun({ tools: o.tools, parts: o.parts, history, ready: o.ready, key: o.key, ...(o.onEvent ? { onEvent: o.onEvent } : {}) });
  try {
    return await runEveSession({
      run,
      question,
      connect: async (signal) => {
        const host = await eveHost(signal);
        return { baseUrl: host.url, bearer: host.token };
      },
      modelLabel: o.modelLabel,
      failedServers: o.failedServers,
      signal: o.signal,
      ...(o.userSignal ? { userSignal: o.userSignal } : {}),
      ...(o.onEvent ? { onEvent: o.onEvent } : {}),
    });
  } finally {
    closeEveRun(run);
  }
}
