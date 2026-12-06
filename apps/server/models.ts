// The server's model choice: the saved settings and keys, the ZDR rule and installed programs. Building the
// AI SDK model is shared with the Android app (packages/shared/src/brain/models.ts).
import { apiModel, type Ready } from "@bt/shared/brain/models";
import { canUse, DEFAULT_CHOICE, type ModelChoice, providerInfo, type UseCheck } from "@bt/shared/core/aiProviders";
import { agentInstalled } from "./agents";
import { getSecrets, getSettings } from "./store";

export { describeModelError, openRouterCache, type Ready } from "@bt/shared/brain/models";

/** The model the assistant uses: the saved choice, or Claude Code with Opus until one is saved. */
export function currentChoice(): ModelChoice {
  return getSettings().assistant ?? DEFAULT_CHOICE;
}

export function assistantCheck(): UseCheck {
  const s = getSettings();
  const choice = currentChoice();
  const check = canUse(choice, choice ? s.providers[choice.provider] : undefined, !!(choice && getSecrets().keys[choice.provider]));
  if (!check.ok || !choice) return check;
  const info = providerInfo(choice.provider)!;
  if (info.kind === "agent" && !agentInstalled(choice.provider))
    return { ok: false, reason: `${info.label} isn't installed on this computer (the \`${info.command}\` command wasn't found).` };
  return check;
}

/**
 * The model to use, or why it can't be used. Never builds a model the ZDR rule refuses. `cacheKey` names the
 * stable prompt (see brain/cache.ts) for providers that take it in the request body.
 */
export function readyModel(opts: { cacheKey?: string } = {}): { ok: true; ready: Ready } | { ok: false; reason: string } {
  const check = assistantCheck();
  if (!check.ok) return check;
  const choice = currentChoice();
  return apiModel({
    choice,
    config: getSettings().providers[choice.provider] ?? {},
    key: getSecrets().keys[choice.provider] ?? "",
    ...(opts.cacheKey ? { cacheKey: opts.cacheKey } : {}),
  });
}
