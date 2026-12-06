import { fallbackCheck, fallbackChoice, fromFallback, shouldFallBack } from "@bt/shared/brain/fallback";
import { describe, expect, it } from "vitest";
import { getSettings, updateSettings } from "../../apps/server/store";

describe("Brain's fallback", () => {
  it("is off unless switched on with a model and an OpenRouter key", () => {
    expect(fallbackCheck(undefined, undefined, true)).toMatchObject({ ok: false });
    expect(fallbackCheck({ on: false, model: "anthropic/claude-sonnet-5.5" }, undefined, true)).toMatchObject({ ok: false });
    expect(fallbackCheck({ on: true, model: " " }, undefined, true)).toMatchObject({ ok: false, reason: expect.stringMatching(/model/) });
    expect(fallbackCheck({ on: true, model: "anthropic/claude-sonnet-5.5" }, undefined, false)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/key/),
    });
    expect(fallbackCheck({ on: true, model: "anthropic/claude-sonnet-5.5" }, undefined, true)).toEqual({ ok: true });
    expect(fallbackChoice({ on: true, model: " mistralai/x " })).toEqual({ provider: "openrouter", model: "mistralai/x" });
    expect(fallbackChoice({ on: false, model: "mistralai/x" })).toBeUndefined();
  });

  it("starts for errors, never after Stop", () => {
    expect(shouldFallBack({ ok: false, error: "The API key was rejected." })).toBe(true);
    expect(shouldFallBack({ ok: false, error: "Stopped." })).toBe(false);
    expect(shouldFallBack({ ok: true, text: "", model: "m", steps: [], studyIds: [], truncated: false, failedServers: [] })).toBe(false);
  });

  it("says the fallback answered, and why; or gives both errors", () => {
    const answer = { ok: true as const, text: "Hi", model: "OpenRouter · x · eve", steps: [], studyIds: [], truncated: false, failedServers: [] };
    const merged = fromFallback("Claude Code runs on your computer.", answer);
    expect(merged).toMatchObject({ ok: true, text: "Hi" });
    expect(merged.ok && merged.note).toBe(
      "The chosen model didn't answer (Claude Code runs on your computer), so the fallback answered: OpenRouter · x · eve.",
    );
    expect(fromFallback("No key.", { ok: false, error: "eve: no" })).toEqual({ ok: false, error: "No key. The fallback didn't answer either: eve: no" });
    expect(fromFallback("No key.", { ok: false, error: "Stopped." })).toEqual({ ok: false, error: "Stopped." });
  });

  it("keeps eve and the fallback in the settings file (eve used to be dropped when read back)", () => {
    updateSettings((s) => {
      s.eve = true;
      s.fallback = { on: true, model: "anthropic/claude-sonnet-5.5" };
    });
    updateSettings((s) => (s.skillsOff = ["evidence-review"]));
    expect(getSettings()).toMatchObject({ eve: true, fallback: { on: true, model: "anthropic/claude-sonnet-5.5" }, skillsOff: ["evidence-review"] });
    updateSettings((s) => {
      delete s.eve;
      delete s.fallback;
      s.skillsOff = [];
    });
  });
});
