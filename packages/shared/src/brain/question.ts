// One question to Brain, the parts every host shares: check the request, prepare the snapshot, tools and
// prompt, and run an API or local model with the built-in loop. The local server adds agent programs, eve
// and research servers around these (apps/server/brain/ask.ts); the Android app uses them as they are.
import type { ModelMessage, ToolSet } from "ai";
import { providerInfo } from "../core/aiProviders";
import type { ClaimAssessment } from "../core/claimEvidence";
import { todayIso } from "../core/dates";
import { measurementsIn } from "../core/measurementCompletion";
import { completeProfileDetails, profileDetailsIn } from "../core/profileCompletion";
import { skillIndex } from "../core/skills";
import { runApiModel } from "./apiModel";
import { cacheKey } from "./cache";
import { ClaimReview } from "./claimReview";
import type { ClaimSearchSession } from "./claimSearchSession";
import type { OnEvent } from "./events";
import { type HealthSnapshot, resultsOverview, safetyOf } from "./healthTools";
import { knowledge } from "./knowledge";
import type { Ready } from "./models";
import { type PromptParts, promptParts } from "./prompt";
import { enabledSkills } from "./skills";
import type { ToolStep } from "./steps";
import { EMPTY_SNAPSHOT, requestTools } from "./tools";

/** The one time limit for every assistant path: API models, agent programs, research and claim checks. */
export const ASSISTANT_TIMEOUT_MS = 10 * 60_000;

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Photos and scanned pages sent with this question (base64 JPEG, shrunk on the person's device, location data removed). */
  images?: { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string }[];
}

export type AssistantReply =
  | {
      ok: true;
      text: string;
      model: string;
      steps: ToolStep[];
      studyIds: string[];
      truncated: boolean;
      failedServers: { name: string; error: string }[];
      claimAssessment?: ClaimAssessment /** e.g. answered without the app's tools */;
      note?: string;
      /** The fallback answered (its note says why). */
      viaFallback?: true;
    }
  | { ok: false; error: string };

export interface AskOptions {
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  researchOnly?: boolean;
  /** Structured, live-retrieval-only public claim check. */
  claimReview?: boolean;
  claimSession?: ClaimSearchSession;
  /** Original typed question, never attached documents. */
  userText?: string;
  /** Tests pass a mock model. */
  ready?: Ready;
  /** Text, tool calls and status as they happen (the streamed answer). The reply is still returned whole. */
  onEvent?: OnEvent;
  /** API and local models: the built-in loop, or eve (Settings → AI models). Defaults to the setting. */
  engine?: "builtin" | "eve";
}

export const STOPPED = { ok: false, error: "Stopped." } as const;

/** Research-only requests keep the newest question only and never touch the caller's snapshot. */
function isolate(messages: ChatMessage[]): ChatMessage[] | undefined {
  const question = messages.filter((m) => m.role === "user").at(-1)?.content;
  if (typeof question !== "string" || !question.trim()) return undefined;
  return [{ role: "user", content: question.trim().slice(0, 20_000) }];
}

/**
 * Profile facts and readings typed in this question, visible to the tools before the page saves them. With
 * pictures, typed readings ("my HbA1c is 5.6%") belong on the picture's review card, dated by the report, so
 * they aren't taken as today's readings (the page doesn't save them either).
 */
function withTypedDetails(snapshot: HealthSnapshot, userText: string | undefined, readings = true): HealthSnapshot {
  // Never change the caller's snapshot while preparing details for this request.
  const current = { ...snapshot.profile };
  const today = todayIso();
  const profile = userText ? completeProfileDetails(current, profileDetailsIn(userText, today), userText, today).profile : current;
  const measurements = [...snapshot.measurements];
  if (userText && readings) {
    for (const reading of measurementsIn(userText, today, knowledge().defs)) {
      if (!measurements.some((m) => m.biomarkerId === reading.biomarkerId && m.date === reading.date))
        measurements.push({ ...reading, id: crypto.randomUUID() });
    }
  }
  return { ...snapshot, profile, measurements };
}

export function modelMessages(messages: ChatMessage[]): ModelMessage[] {
  return messages.map(
    (m): ModelMessage =>
      m.role === "user" && m.images?.length
        ? {
            role: "user",
            content: [{ type: "text", text: m.content }, ...m.images.map((i) => ({ type: "file" as const, data: i.data, mediaType: i.mediaType }))],
          }
        : { role: m.role, content: m.content },
  );
}

export interface Prepared {
  messages: ChatMessage[];
  snapshot: HealthSnapshot;
  requestText: string;
  images: NonNullable<ChatMessage["images"]>;
  scope: "claim" | "research" | "personal";
  opts: AskOptions;
}

/** Checks the request and prepares its messages and snapshot (research-only questions get neither history nor data). */
export function prepareQuestion(messages: ChatMessage[], snapshot: HealthSnapshot, opts: AskOptions): { ok: true; q: Prepared } | { ok: false; error: string } {
  if (opts.claimReview) opts = { ...opts, researchOnly: true };
  if (opts.signal?.aborted) return STOPPED;
  // Isolation is enforced here too, for direct callers, before readiness, tools or prompt construction.
  if (opts.researchOnly) {
    const only = isolate(messages);
    if (!only) return { ok: false, error: "Ask a question." };
    messages = only;
    snapshot = { ...EMPTY_SNAPSHOT, profile: {} };
  }
  const latest = messages.at(-1);
  const requestText = latest?.role === "user" ? latest.content : "";
  const images = latest?.role === "user" ? (latest.images ?? []) : [];
  if (
    !opts.researchOnly &&
    opts.userText !== undefined &&
    (typeof opts.userText !== "string" || !opts.userText.trim() || !requestText.startsWith(opts.userText))
  ) {
    return { ok: false, error: "The typed question does not match the latest message." };
  }
  if (!opts.researchOnly) snapshot = withTypedDetails(snapshot, opts.userText, images.length === 0);
  const scope = opts.claimReview ? "claim" : opts.researchOnly ? "research" : "personal";
  return { ok: true, q: { messages, snapshot, requestText, images, scope, opts } };
}

export interface Setup {
  tools: ToolSet;
  parts: PromptParts;
  key: string;
  claim: ClaimReview | undefined;
  signal: AbortSignal;
}

/** The question's tools, prompt and time limit. `research` is the research servers' tools (none on the phone). */
export function setupQuestion(
  q: Prepared,
  research: { tools: ToolSet; servers: { id: string; name: string; about: string }[] } = { tools: {}, servers: [] },
): Setup {
  const { opts, snapshot } = q;
  const claim = opts.claimReview ? new ClaimReview(opts.claimSession) : undefined;
  let tools = opts.claimSession
    ? { ...opts.claimSession.tools }
    : requestTools({
        snapshot,
        researchOnly: opts.researchOnly,
        claimReview: opts.claimReview,
        serverTools: research.tools,
        fetchFn: opts.fetchFn,
        userText: opts.userText,
        requestText: q.requestText,
        images: q.images.length > 0,
      });
  if (claim) tools = claim.prepare(tools);
  const parts = promptParts({
    skills: skillIndex(enabledSkills()),
    cautious: !opts.researchOnly && safetyOf(snapshot).length > 0,
    critical: opts.researchOnly ? [] : resultsOverview(snapshot).critical,
    researchOnly: opts.researchOnly,
    mcpServers: research.servers,
  });
  if (claim) parts.stable += claim.prompt();
  const key = cacheKey(q.scope, parts.stable);
  const signal = opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(ASSISTANT_TIMEOUT_MS)]) : AbortSignal.timeout(ASSISTANT_TIMEOUT_MS);
  return { tools, parts, key, claim, signal };
}

/** "Anthropic · Claude Sonnet 4.5": the model as the answer names it. */
export function modelLabel(ready: Ready): string {
  const info = providerInfo(ready.choice.provider);
  const label = info?.models.find((m) => m.id === ready.choice.model)?.label ?? (ready.choice.model || "default model");
  return `${info?.label ?? ready.choice.provider} · ${label.replace(/ \(fastest\)$/, "")}`;
}

/** Runs the question with an API or local model in the built-in loop. */
export function answerWithModel(q: Prepared, s: Setup, ready: Ready, failedServers: { name: string; error: string }[] = []): Promise<AssistantReply> {
  return runApiModel({
    ready,
    parts: s.parts,
    messages: modelMessages(q.messages),
    tools: s.tools,
    key: s.key,
    claim: s.claim,
    modelLabel: modelLabel(ready),
    maxOutputTokens: q.opts.claimSession?.research.depth === "deep" ? 16_000 : 8000,
    failedServers,
    signal: s.signal,
    userSignal: q.opts.signal,
    ...(q.opts.onEvent ? { onEvent: q.opts.onEvent } : {}),
  });
}
