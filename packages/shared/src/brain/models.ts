// Turns a provider and model into an AI SDK model, the same way for the local server and the Android app.
// Whether the choice may be used (zero data retention, a key, an installed program) is checked by the host
// before this is called (canUse in core/aiProviders.ts); this never decides that.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { type ModelChoice, type ProviderConfig, providerInfo } from "../core/aiProviders";
import type { ProviderOptions } from "./cache";
import { zdrFetch } from "./openrouter";

export interface Ready {
  model: LanguageModel;
  /** Per-provider options, e.g. telling OpenAI not to store anything. */
  providerOptions: ProviderOptions;
  choice: ModelChoice;
}

export interface ModelInputs {
  choice: ModelChoice;
  config?: ProviderConfig;
  /** The key, or a stand-in when the host adds the real one to each request (the Android app does). */
  key: string;
  /** Requests go through this (the Android app's goes through its native side). Defaults to fetch. */
  fetch?: typeof fetch;
  /** Names the stable prompt (cache.ts) for providers that take it in the request body. */
  cacheKey?: string;
}

/** The AI SDK model for an API or local provider, or why there is none (agent programs don't run through an API). */
export function apiModel(o: ModelInputs): { ok: true; ready: Ready } | { ok: false; reason: string } {
  const { choice, key } = o;
  const effort = choice.effort;
  const info = providerInfo(choice.provider);
  if (!info) return { ok: false, reason: "Unknown provider." };
  const baseURL = (o.config?.baseURL?.trim() || info.defaultBaseURL || "").replace(/\/+$/, "");
  const f = o.fetch ? { fetch: o.fetch } : {};

  switch (choice.provider) {
    case "anthropic":
      return {
        ok: true,
        ready: {
          model: createAnthropic({ apiKey: key, baseURL: "https://api.anthropic.com/v1", ...f })(choice.model),
          providerOptions: effort ? { anthropic: { effort } } : {},
          choice,
        },
      };
    case "openai":
      // Chat Completions, and store: false, so OpenAI keeps no copy of the response.
      return {
        ok: true,
        ready: {
          model: createOpenAI({ apiKey: key, baseURL: "https://api.openai.com/v1", ...f }).chat(choice.model),
          providerOptions: { openai: { store: false, ...(effort ? { reasoningEffort: effort } : {}) } },
          choice,
        },
      };
    case "mistral":
      return {
        ok: true,
        ready: {
          model: createMistral({ apiKey: key, baseURL: "https://api.mistral.ai/v1", ...f })(choice.model),
          providerOptions: effort ? { mistral: { reasoningEffort: effort } } : {},
          choice,
        },
      };
    case "openrouter": {
      // Zero data retention is requested on every call (see openrouter.ts), plus prompt caching (openRouterCache).
      const p = createOpenAICompatible({
        name: "openrouter",
        baseURL,
        apiKey: key,
        fetch: zdrFetch(o.fetch ?? fetch, { ...(effort ? { reasoning: { effort } } : {}), ...openRouterCache(choice.model, o.cacheKey) }),
      });
      return { ok: true, ready: { model: p.chatModel(choice.model), providerOptions: {}, choice } };
    }
    case "claude-code":
    case "codex":
    case "hermes":
    case "openclaw":
      return { ok: false, reason: `${info.label} runs as an agent program, not through an API.` };
    case "custom":
    case "ollama":
    case "lmstudio": {
      const p = createOpenAICompatible({ name: choice.provider, baseURL, ...(key ? { apiKey: key } : {}), ...f });
      return { ok: true, ready: { model: p.chatModel(choice.model), providerOptions: {}, choice } };
    }
  }
}

/**
 * OpenRouter's prompt-cache fields: a stable session for the same prompt, and a cache point for Anthropic
 * models (other providers there cache automatically). The key is a hash of the rules, never personal data.
 */
export function openRouterCache(model: string, cacheKey?: string): Record<string, unknown> {
  return {
    ...(cacheKey ? { session_id: cacheKey.slice(0, 256) } : {}),
    ...(/^~?anthropic\//i.test(model) ? { cache_control: { type: "ephemeral" } } : {}),
  };
}

/** Plain-language message for a failed model call. Never includes keys. */
export function describeModelError(e: unknown): string {
  const status = typeof e === "object" && e !== null && "statusCode" in e ? Number((e as { statusCode: unknown }).statusCode) : undefined;
  if (status === 401 || status === 403) return "The API key was rejected. Check it in Settings → AI models.";
  if (status === 404) return "The model wasn't found. Check the model name in Settings → AI models.";
  if (status === 429) return "Too many requests, or no credit left on the account. Try again later.";
  if (status && status >= 500) return "The AI service is having problems. Try again later.";
  const msg = e instanceof Error ? e.message : String(e);
  if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(msg)) return "Couldn't reach the AI service. If it's a local model, check that it's running.";
  if (/abort|timed? ?out/i.test(msg)) return "The AI service took too long to answer (the limit is 10 minutes).";
  return `The AI service returned an error: ${msg.replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]").slice(0, 200)}`;
}
