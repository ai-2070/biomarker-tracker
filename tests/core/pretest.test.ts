import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addDays } from "@bt/shared/core/dates";
import { hoursText, type PretestKnowledge, pretestFindings, validatePretest } from "@bt/shared/core/pretest";
import type { Measurement, ProtocolEntry } from "@bt/shared/core/types";
import { describe, expect, it } from "vitest";

const K = join(__dirname, "..", "..", "knowledge");
const knowledge = JSON.parse(readFileSync(join(K, "pretest", "notes.json"), "utf8")) as PretestKnowledge;
const markerIds = new Set(readdirSync(join(K, "biomarkers")).map((f) => f.replace(".json", "")));

let n = 0;
const m = (biomarkerId: string, value: number, date: string): Measurement => ({
  id: `m${n++}`,
  biomarkerId,
  value,
  originalValue: value,
  originalUnit: "x",
  date,
  source: "device",
});
const TEST = "2026-03-10";
const run = (measurements: Measurement[], testMarkers: string[], extra: { protocols?: ProtocolEntry[]; checkIns?: { habitId: string; date: string }[] } = {}) =>
  pretestFindings({
    date: TEST,
    testMarkers: new Set(testMarkers),
    measurements,
    protocols: extra.protocols ?? [],
    knowledge,
    ...(extra.checkIns ? { checkIns: extra.checkIns } : {}),
  });
const days = (from: number, to: number, f: (d: string) => Measurement) => Array.from({ length: to - from + 1 }, (_, i) => f(addDays(TEST, -(to - i))));

describe("knowledge/pretest/notes.json", () => {
  it("is valid, with known markers, sources and no advice or diagnosis", () => {
    expect(validatePretest(knowledge, markerIds)).toEqual([]);
  });
  it("the validator catches advice", () => {
    const bad = {
      ...knowledge,
      notes: [{ ...knowledge.notes[0]!, text: "You should take a rest day before a test because CK can be raised for days after hard exercise." }],
    };
    expect(validatePretest(bad, markerIds).some((e) => e.includes("prescribing"))).toBe(true);
  });
});

describe("pretestFindings: sleep", () => {
  it("a short night before the test: the insulin note, not CRP or testosterone", () => {
    const f = run([m("sleep_duration", 4.5, TEST)], ["insulin", "glucose", "crp_hs", "testosterone"]);
    expect(f.map((x) => x.noteId)).toEqual(["short-night-insulin"]);
    expect(f[0]!.fact).toBe("Your device recorded 4 h 30 min of sleep the night before this test.");
    expect(f[0]!.markers).toEqual(["insulin", "glucose"]);
  });
  it("3 of 4 short nights add the CRP note; a week averaging 5 h or less adds testosterone", () => {
    const short = days(0, 6, (d) => m("sleep_duration", 4.8, d));
    const ids = run(short, ["glucose", "crp_hs", "testosterone"]).map((x) => x.noteId);
    expect(ids).toEqual(["short-night-insulin", "short-nights-crp", "short-week-testosterone"]);
  });
  it("normal sleep, or a test without those markers, adds nothing", () => {
    expect(
      run(
        days(0, 6, (d) => m("sleep_duration", 7.2, d)),
        ["glucose", "crp_hs"],
      ),
    ).toEqual([]);
    expect(run([m("sleep_duration", 3, TEST)], ["ferritin"])).toEqual([]);
  });
});

describe("pretestFindings: exercise", () => {
  const usual = days(4, 40, (d) => m("active_minutes", 30, d));
  it("a day with twice the usual activity counts only within each note's days", () => {
    const hard3DaysBefore = [...usual.filter((x) => x.date !== addDays(TEST, -3)), m("active_minutes", 120, addDays(TEST, -3))];
    const ids = run(hard3DaysBefore, ["ck", "alt", "crp_hs", "wbc"]).map((x) => x.noteId);
    expect(ids).toEqual(["exertion-ck", "exertion-liver"]);
    const yesterday = [...usual, m("active_minutes", 120, addDays(TEST, -1))];
    expect(run(yesterday, ["ck", "crp_hs", "wbc"]).map((x) => x.noteId)).toEqual(["exertion-ck", "exertion-crp", "exertion-white-cells"]);
    expect(run(yesterday, ["wbc"])[0]!.fact).toMatch(/120 active minutes .* more than twice your usual day/);
  });
  it("needs 14 days of usual data before calling a day unusual", () => {
    expect(run([m("active_minutes", 30, addDays(TEST, -3)), m("active_minutes", 200, addDays(TEST, -1))], ["ck"])).toEqual([]);
  });
  it("a ticked habit with an exercise word counts; walking doesn't", () => {
    const lift = { id: "h1", label: "Weight lifting", category: "lifestyle", start: "2026-01-01" } as ProtocolEntry;
    const walk = { id: "h2", label: "Walking 30 minutes", category: "lifestyle", start: "2026-01-01" } as ProtocolEntry;
    const f = run([], ["ast"], { protocols: [lift, walk], checkIns: [{ habitId: "h1", date: addDays(TEST, -2) }] });
    expect(f.map((x) => x.fact)).toEqual([`You ticked "Weight lifting" on ${addDays(TEST, -2)}.`]);
    expect(run([], ["ast"], { protocols: [walk], checkIns: [{ habitId: "h2", date: addDays(TEST, -1) }] })).toEqual([]);
  });
});

describe("hoursText", () => {
  it("writes hours and minutes", () => {
    expect(hoursText(4.5)).toBe("4 h 30 min");
    expect(hoursText(5)).toBe("5 h");
  });
});
