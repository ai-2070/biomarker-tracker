// Brain's settings in the Android app: the chosen model, each provider's confirmations (zero retention,
// region) and switched-off skills. Kept in the app's own storage on this phone, like the desktop's
// data/settings.json. No keys here: those stay in the Android keystore (native.ts).
import type { FallbackSetting } from "@bt/shared/brain/fallback";
import { type ModelChoice, PROVIDERS, type ProviderConfig, type ProviderId, providerInfo } from "@bt/shared/core/aiProviders";

/** What Brain can use on the phone: providers reached with a key. Everything else runs on a computer. */
export const PHONE_PROVIDERS: readonly ProviderId[] = ["anthropic", "openai", "mistral", "openrouter"];
export const onPhone = (id: ProviderId) => PHONE_PROVIDERS.includes(id);

/** Why a provider can't be used on the phone (the user's wording, 2026-12-05: connecting to the computer is coming). */
export function notOnPhone(id: ProviderId): string {
  const label = providerInfo(id)?.label ?? id;
  return id === "custom"
    ? `${label} isn't available in the phone app yet. On the phone, choose Anthropic, OpenAI, Mistral or OpenRouter.`
    : `${label} runs on your computer. To use it from the phone, the phone has to be connected to your computer, which is coming soon. On the phone, choose Anthropic, OpenAI, Mistral or OpenRouter.`;
}

export interface PhoneAiSettings {
  assistant?: ModelChoice;
  /** The OpenRouter fallback, answered by eve on this phone (off by default). */
  fallback?: FallbackSetting;
  providers: Partial<Record<ProviderId, ProviderConfig>>;
  skillsOff: string[];
}

const KEY = "bt:brain-settings";

export function phoneSettings(): PhoneAiSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<PhoneAiSettings> | null;
    const ids = new Set(PROVIDERS.map((p) => p.id));
    return {
      ...(v?.assistant && ids.has(v.assistant.provider) ? { assistant: v.assistant } : {}),
      ...(v?.fallback && typeof v.fallback.on === "boolean" && typeof v.fallback.model === "string"
        ? { fallback: { on: v.fallback.on, model: v.fallback.model.slice(0, 120) } }
        : {}),
      providers: v?.providers && typeof v.providers === "object" ? v.providers : {},
      skillsOff: Array.isArray(v?.skillsOff) ? v.skillsOff.filter((s): s is string => typeof s === "string") : [],
    };
  } catch {
    return { providers: {}, skillsOff: [] };
  }
}

export function updatePhoneSettings(change: (s: PhoneAiSettings) => void): PhoneAiSettings {
  const s = phoneSettings();
  change(s);
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}
