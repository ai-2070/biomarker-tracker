// What the page's tRPC calls do in the Android app, where there is no local server: Brain's settings, model
// test and skills, with keys in the Android keystore. Profiles go through phoneProfiles.ts, not here.
// Everything that needs the computer (agent programs, local models, eve, research servers, the person's own
// skills, claim checks) answers with a plain sentence instead.
import type { ApiServices, ServerStatus } from "@bt/shared/api/types";
import { fallbackCheck, fallbackChoice } from "@bt/shared/brain/fallback";
import { apiModel, describeModelError, type Ready } from "@bt/shared/brain/models";
import { openRouterModels } from "@bt/shared/brain/openrouter";
import { canUse, DEFAULT_CHOICE, type ModelChoice, modelEfforts, PROVIDERS, type ProviderId, providerInfo, type UseCheck } from "@bt/shared/core/aiProviders";
import { MCP_PRESETS } from "@bt/shared/core/mcpPresets";
import { parseSkill, skillId } from "@bt/shared/core/skills";
import { generateText } from "ai";
import { allSkills, BUNDLED_SKILLS, ownSkillFiles, saveOwnSkillFiles } from "./host";
import { nativeFetch, savedKeys, saveKey, type Target } from "./native";
import { notOnPhone, onPhone, phoneSettings, updatePhoneSettings } from "./settings";

/** An error the page shows as it is, with an HTTP status like the server's (the router keeps both). */
export class PhoneError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const NEEDS_COMPUTER = "This works in the app on your computer. Connecting the phone to your computer is coming soon.";

let keys = new Set<string>();
/** Reads which providers have a key saved on this phone (once at start, and after each change). */
export async function refreshKeys(): Promise<void> {
  keys = await savedKeys();
}

function providerOf(id: string): ProviderId {
  if (!providerInfo(id)) throw new PhoneError(404, "Unknown provider.");
  return id as ProviderId;
}

/** The chosen model, or (until one is saved) Claude Code as on the desktop, which says to choose another on the phone. */
export function currentChoice(): ModelChoice {
  return phoneSettings().assistant ?? DEFAULT_CHOICE;
}

export function assistantCheck(): UseCheck {
  const choice = currentChoice();
  if (!onPhone(choice.provider)) return { ok: false, reason: notOnPhone(choice.provider) };
  return canUse(choice, phoneSettings().providers[choice.provider], keys.has(choice.provider));
}

export function fallbackState() {
  const s = phoneSettings();
  const f = s.fallback ?? { on: false, model: "" };
  return { ...f, ready: fallbackCheck(f, s.providers.openrouter, keys.has("openrouter")) };
}

/** The fallback's OpenRouter model, when it is switched on and can be used. */
export function fallbackReady(cacheKey: string): Ready | undefined {
  const s = phoneSettings();
  const choice = fallbackChoice(s.fallback);
  if (!choice || !fallbackState().ready.ok) return undefined;
  const built = apiModel({ choice, config: s.providers.openrouter ?? {}, key: "kept-on-this-phone", fetch: nativeFetch("openrouter"), cacheKey });
  return built.ok ? built.ready : undefined;
}

/** The model, built like the server's, with requests going through the native side (which adds the key). */
export function readyModel(cacheKey?: string): { ok: true; ready: Ready } | { ok: false; reason: string } {
  const check = assistantCheck();
  if (!check.ok) return check;
  const choice = currentChoice();
  return apiModel({
    choice,
    config: phoneSettings().providers[choice.provider] ?? {},
    // A stand-in: the native side replaces it with the saved key.
    key: "kept-on-this-phone",
    fetch: nativeFetch(choice.provider as Target),
    ...(cacheKey ? { cacheKey } : {}),
  });
}

/** Ready when the chosen model can answer, or when the fallback can (it answers instead, and says so). */
const status = (): ServerStatus => {
  const check = assistantCheck();
  return {
    app: "biomarker-tracker",
    assistant: currentChoice(),
    chosen: !!phoneSettings().assistant,
    ready: check.ok || !fallbackState().ready.ok ? check : { ok: true },
  };
};

const computerOnly = (): never => {
  throw new PhoneError(400, NEEDS_COMPUTER);
};

export const phoneServices: ApiServices = {
  status,

  settings: {
    async get() {
      const s = phoneSettings();
      return {
        ...status(),
        providers: PROVIDERS,
        configs: s.providers,
        hasKey: Object.fromEntries(PROVIDERS.map((p) => [p.id, keys.has(p.id)])),
        installed: Object.fromEntries(PROVIDERS.filter((p) => p.kind === "agent").map((p) => [p.id, false])),
        hermesConnected: false,
        eve: { on: false, built: false },
        fallback: fallbackState(),
      };
    },
    setFallback({ on, model }) {
      updatePhoneSettings((s) => (s.fallback = { on, model: model.trim() }));
      return { ok: true, fallback: fallbackState() };
    },
    setEve: async () => computerOnly(),
    loadedModels: async () => ({ models: [], error: NEEDS_COMPUTER }),
    async openRouterModels() {
      try {
        return { models: await openRouterModels(nativeFetch("public")) };
      } catch (e) {
        return { models: [], error: `Couldn't load OpenRouter's model list: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
    connectHermes: async () => ({ ok: false, error: NEEDS_COMPUTER }),

    async setProvider(id, change) {
      const p = providerOf(id);
      if (!onPhone(p)) throw new PhoneError(400, notOnPhone(p));
      updatePhoneSettings((s) => {
        const c = { ...(s.providers[p] ?? {}) };
        if (change.zdrConfirmed !== undefined) c.zdrConfirmed = change.zdrConfirmed;
        if (change.region) c.region = change.region;
        s.providers[p] = c;
      });
      if (change.key !== undefined) {
        await saveKey(p, change.key?.trim() || null);
        await refreshKeys();
      }
      return { ok: true, ready: assistantCheck() };
    },

    setAssistant({ provider: id, model: rawModel, effort }) {
      const provider = providerOf(id);
      if (!onPhone(provider)) throw new PhoneError(400, notOnPhone(provider));
      const model = rawModel.trim();
      if (!model && !providerInfo(provider)?.modelOptional) throw new PhoneError(400, "Choose a model.");
      if (effort !== undefined && !modelEfforts(provider, model).includes(effort)) throw new PhoneError(400, "This model doesn't support that effort level.");
      updatePhoneSettings((s) => (s.assistant = { provider, model, ...(effort ? { effort } : {}) }));
      return { ok: true, ready: assistantCheck() };
    },

    async test() {
      const r = readyModel();
      if (!r.ok) return { ok: false, error: r.reason };
      try {
        const res = await generateText({
          model: r.ready.model,
          prompt: "Reply with the single word OK.",
          maxOutputTokens: 200,
          providerOptions: r.ready.providerOptions,
          abortSignal: AbortSignal.timeout(60_000),
        });
        return { ok: true, reply: res.text.slice(0, 100) };
      } catch (e) {
        return { ok: false, error: describeModelError(e) };
      }
    },
  },

  openAgentTerminal: () => ({ ok: false, error: NEEDS_COMPUTER }),

  skills: {
    list: () => {
      const off = new Set(phoneSettings().skillsOff);
      return allSkills().map(({ body: _b, ...s }) => ({ ...s, enabled: !off.has(s.id) }));
    },
    get(id) {
      const s = allSkills().find((x) => x.id === id);
      if (!s) throw new PhoneError(404, "No skill with that name.");
      return s;
    },
    setEnabled(id, enabled) {
      if (!allSkills().some((s) => s.id === id)) throw new PhoneError(404, "No skill with that name.");
      updatePhoneSettings((s) => {
        const off = new Set(s.skillsOff);
        if (enabled) off.delete(id);
        else off.add(id);
        s.skillsOff = [...off];
      });
    },
    /** The person's own skill, kept on this phone, like the computer's data/skills (it can't replace a bundled one). */
    add(markdown) {
      const r = parseSkill(markdown);
      if (!r.ok) throw new PhoneError(400, r.error);
      const id = skillId(r.name);
      if (!id) throw new PhoneError(400, "The name needs letters or numbers.");
      if (BUNDLED_SKILLS.some((s) => s.id === id)) throw new PhoneError(400, "A built-in skill already has this name. Choose another name.");
      saveOwnSkillFiles({ ...ownSkillFiles(), [id]: markdown.replace(/\r\n/g, "\n") });
      return { id, name: r.name, description: r.description, body: r.body, source: "custom" };
    },
    remove(id) {
      const s = allSkills().find((x) => x.id === id);
      if (!s) throw new PhoneError(404, "No skill with that name.");
      if (s.source !== "custom") throw new PhoneError(400, "Built-in skills can be switched off, not deleted.");
      const { [id]: _gone, ...rest } = ownSkillFiles();
      saveOwnSkillFiles(rest);
    },
  },

  // Research servers run on the phone (mcp.ts); your own custom ones stay on the computer.
  mcp: {
    list: async () => ({ presets: MCP_PRESETS, servers: await (await import("./mcp")).listServers(), npx: true }),
    addPreset: async (presetId) => (await import("./mcp")).addPreset(presetId),
    addCustom: computerOnly,
    update: async (id, patch) => (await import("./mcp")).updateServer(id, patch),
    async test(id) {
      try {
        return { ok: true, ...(await (await import("./mcp")).testServer(id)) };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    remove: async (id) => (await import("./mcp")).removeServer(id),
  },

  profiles: {
    list: computerOnly,
    create: computerOnly,
    setActive: computerOnly,
    data: computerOnly,
    save: computerOnly,
    saveParts: computerOnly,
    remove: computerOnly,
    reveal: async () => computerOnly(),
    files: () => [],
    removeFile: computerOnly,
  },

  checkClaim: async (request, signal) => (await import("./assistant")).checkClaim(request, signal),
};
