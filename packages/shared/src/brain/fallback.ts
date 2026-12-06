// Brain's fallback (the user's request, 2026-12-05): when the chosen model or program can't answer (an
// error, or it can't be used here, e.g. Claude Code on the phone), the question is asked once more with an
// OpenRouter model the person chose, through eve when the host has it. Off by default: it sends the
// question and data to a second provider, and the answer says it came from the fallback.
import { canUse, type ModelChoice, type ProviderConfig, type UseCheck } from "../core/aiProviders";
import type { AssistantReply } from "./question";

export interface FallbackSetting {
  on: boolean;
  /** An OpenRouter model id (zero-retention endpoints only, like every OpenRouter request). */
  model: string;
}

export function fallbackChoice(f: FallbackSetting | undefined): ModelChoice | undefined {
  return f?.on && f.model.trim() ? { provider: "openrouter", model: f.model.trim() } : undefined;
}

/** Whether the fallback can be used: switched on, a model chosen, and OpenRouter's key saved. */
export function fallbackCheck(f: FallbackSetting | undefined, openrouter: ProviderConfig | undefined, hasKey: boolean): UseCheck {
  if (!f?.on) return { ok: false, reason: "The fallback is off." };
  if (!f.model.trim()) return { ok: false, reason: "Choose the fallback's OpenRouter model." };
  if (!hasKey) return { ok: false, reason: "Add an OpenRouter key (or sign in to OpenRouter) for the fallback." };
  return canUse(fallbackChoice(f), openrouter, hasKey);
}

/** An answer that failed for a reason the fallback can help with (not when the person pressed Stop). */
export function shouldFallBack(reply: AssistantReply): reply is { ok: false; error: string } {
  return !reply.ok && reply.error !== "Stopped.";
}

/** The fallback's reply, saying why it answered; or both errors when it couldn't answer either. */
export function fromFallback(primaryError: string, reply: AssistantReply): AssistantReply {
  if (!reply.ok) return reply.error === "Stopped." ? reply : { ok: false, error: `${primaryError} The fallback didn't answer either: ${reply.error}` };
  const why = `The chosen model didn't answer (${primaryError.replace(/\.$/, "")}), so the fallback answered: ${reply.model}.`;
  return { ...reply, note: reply.note ? `${why} ${reply.note}` : why, viaFallback: true };
}
