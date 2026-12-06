// One question to Brain: choose the mode and the engine, prepare the data, prompt and tools, and run it.
// Modes: personal (the person's data and proposal tools), research-only (public research, no personal data),
// claim review (research-only with a structured, submitted assessment) and claim session (an audited claim
// workflow with its own tools). Engines: an API or local model (apiModel.ts) or an agent program (agentRun.ts).
// The parts the Android app shares (checking, tools, prompt, the built-in loop) are in
// packages/shared/src/brain/question.ts; this adds agent programs, eve, the research servers and the fallback.

import { fallbackCheck, fallbackChoice, fromFallback, shouldFallBack } from "@bt/shared/brain/fallback";
import { apiModel } from "@bt/shared/brain/models";
import {
  type AskOptions,
  type AssistantReply,
  answerWithModel,
  type ChatMessage,
  modelLabel,
  type Prepared,
  prepareQuestion,
  STOPPED,
  setupQuestion,
} from "@bt/shared/brain/question";
import type { ToolSet } from "ai";
import { isAgent } from "../agents";
import { eveBuilt } from "../eve/host";
import { runEveQuestion } from "../eve/run";
import type { HealthSnapshot } from "../healthTools";
import "../knowledge";
import { assistantTools } from "../mcp";
import { assistantCheck, currentChoice, type Ready, readyModel } from "../models";
import "../skills";
import { getSecrets, getSettings } from "../store";
import { runAgentQuestion } from "./agentRun";

export { ASSISTANT_TIMEOUT_MS, type AskOptions, type AssistantReply, type ChatMessage } from "@bt/shared/brain/question";

type Servers = { tools: ToolSet; servers: { id: string; name: string; about: string }[]; failed: { name: string; error: string }[] };

export async function ask(messages: ChatMessage[], snapshot: HealthSnapshot, opts: AskOptions = {}): Promise<AssistantReply> {
  const prepared = prepareQuestion(messages, snapshot, opts);
  if (!prepared.ok) return prepared;
  const q = prepared.q;
  // Research servers, started once for the question (an audited claim session brings its own tools).
  let servers: Promise<Servers> | undefined;
  const research = () => (servers ??= q.opts.claimSession ? Promise.resolve({ tools: {}, servers: [], failed: [] }) : assistantTools());

  const reply = await answer(q, research);
  // Tests pass their own model: no fallback there.
  if (!shouldFallBack(reply) || q.opts.ready || q.opts.signal?.aborted) return reply;
  const fallback = fallbackReady(q.scope);
  if (!fallback) return reply;
  q.opts.onEvent?.({ kind: "status", text: "The chosen model didn't answer. Asking the fallback…" });
  return fromFallback(reply.error, await answerWithFallback(q, fallback, await research()));
}

/** The question with the chosen model or program. */
async function answer(q: Prepared, research: () => Promise<Servers>): Promise<AssistantReply> {
  const opts = q.opts;
  // Which engine answers.
  const choice = currentChoice();
  const agent = !opts.ready && choice && isAgent(choice.provider) ? choice : undefined;
  // Readiness before anything starts (research servers, prompts). OpenRouter's session is per mode.
  let ready: Ready | undefined = opts.ready;
  if (agent) {
    const check = assistantCheck();
    if (!check.ok) return { ok: false, error: check.reason };
  } else if (!ready) {
    const r = readyModel({ cacheKey: `biomarker-tracker-${q.scope}` });
    if (!r.ok) return { ok: false, error: r.reason };
    ready = r.ready;
  }

  const servers = await research();
  if (opts.signal?.aborted) return STOPPED;
  const s = setupQuestion(q, servers);

  if (agent) {
    return runAgentQuestion({
      agent,
      parts: s.parts,
      messages: q.messages,
      images: q.images,
      tools: s.tools,
      snapshot: q.snapshot,
      researchOnly: !!opts.researchOnly,
      claim: s.claim,
      failedServers: servers.failed,
      signal: s.signal,
      userSignal: opts.signal,
      ...(opts.onEvent ? { onEvent: opts.onEvent } : {}),
    });
  }

  if (!ready) return { ok: false, error: "Set up a model first." };
  // eve (opt-in) for ordinary questions; claim checks and photos keep the built-in loop.
  const engine = opts.engine ?? (getSettings().eve === true ? "eve" : "builtin");
  if (engine === "eve" && !s.claim && !q.messages.some((m) => m.images?.length)) {
    return runEveQuestion({
      ready,
      parts: s.parts,
      messages: q.messages,
      tools: s.tools,
      key: s.key,
      modelLabel: modelLabel(ready),
      failedServers: servers.failed,
      signal: s.signal,
      userSignal: opts.signal,
      ...(opts.onEvent ? { onEvent: opts.onEvent } : {}),
    });
  }
  return answerWithModel(q, s, ready, servers.failed);
}

/** The fallback's OpenRouter model, when it is switched on and can be used. */
function fallbackReady(scope: string): Ready | undefined {
  const s = getSettings();
  const key = getSecrets().keys.openrouter ?? "";
  const choice = fallbackChoice(s.fallback);
  if (!choice || !fallbackCheck(s.fallback, s.providers.openrouter, !!key).ok) return undefined;
  const built = apiModel({ choice, config: s.providers.openrouter ?? {}, key, cacheKey: `biomarker-tracker-${scope}` });
  return built.ok ? built.ready : undefined;
}

/** The fallback answers through eve (when it's built), or the built-in loop for claim checks, photos or without eve. */
async function answerWithFallback(q: Prepared, ready: Ready, servers: Servers): Promise<AssistantReply> {
  const s = setupQuestion(q, servers);
  if (eveBuilt() && !s.claim && !q.messages.some((m) => m.images?.length)) {
    return runEveQuestion({
      ready,
      parts: s.parts,
      messages: q.messages,
      tools: s.tools,
      key: s.key,
      modelLabel: modelLabel(ready),
      failedServers: servers.failed,
      signal: s.signal,
      userSignal: q.opts.signal,
      ...(q.opts.onEvent ? { onEvent: q.opts.onEvent } : {}),
    });
  }
  return answerWithModel(q, s, ready, servers.failed);
}
