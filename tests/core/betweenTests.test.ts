import { betweenTests, testTogether } from "@bt/shared/core/betweenTests";
import { addDays } from "@bt/shared/core/dates";
import type { MarkerGroupDef } from "@bt/shared/core/markerGroups";
import type { BiomarkerDef, Measurement, ProtocolEntry } from "@bt/shared/core/types";
import { describe, expect, it } from "vitest";

let n = 0;
const m = (biomarkerId: string, value: number, date: string, extra: Partial<Measurement> = {}): Measurement => ({
  id: `m${n++}`,
  biomarkerId,
  value,
  originalValue: value,
  originalUnit: "x",
  date,
  source: "manual",
  ...extra,
});
const A = "2025-01-10";
const B = "2025-07-10";
const blood = (id: string) => !["sleep_duration", "steps", "weight"].includes(id);
const daily = (id: string, end: string, days: number, v: number) => Array.from({ length: days }, (_, i) => m(id, v, addDays(end, -i)));

describe("betweenTests", () => {
  it("habits started and stopped in between, never those before or after", () => {
    const p = (id: string, start: string, end?: string) => ({ id, label: id, category: "diet", start, ...(end ? { end } : {}) }) as ProtocolEntry;
    const r = betweenTests({
      from: A,
      to: B,
      measurements: [],
      protocols: [p("before", "2024-01-01"), p("started", "2025-03-01"), p("stopped", "2024-06-01", "2025-04-01"), p("later", "2025-08-01")],
      isBlood: blood,
    });
    expect(r.started.map((x) => x.id)).toEqual(["started"]);
    expect(r.stopped.map((x) => x.id)).toEqual(["stopped"]);
  });
  it("averages daily data over the 30 days before each test, with 7 days on each side", () => {
    const ms = [...daily("sleep_duration", A, 20, 7.5), ...daily("sleep_duration", B, 20, 6), ...daily("steps", A, 5, 9000), ...daily("steps", B, 20, 4000)];
    const r = betweenTests({ from: A, to: B, measurements: ms, protocols: [], isBlood: blood });
    expect(r.body).toEqual([{ id: "sleep_duration", kind: "average", before: 7.5, after: 6, counts: [20, 20] }]);
  });
  it("latest weight within 30 days of each test", () => {
    const ms = [m("weight", 80, addDays(A, -40)), m("weight", 78, addDays(A, -3)), m("weight", 74, addDays(B, -1))];
    expect(betweenTests({ from: A, to: B, measurements: ms, protocols: [], isBlood: blood }).body).toEqual([
      { id: "weight", kind: "latest", before: 78, after: 74, counts: [1, 1] },
    ]);
  });
  it("names a lab change and a fasting change, ignoring calculated rows", () => {
    const ms = [
      m("glucose", 5, A, { lab: "Lab One", fasted: true }),
      m("ldl", 3, A, { lab: "Lab One" }),
      m("glucose", 5.8, B, { lab: "Lab Two", fasted: false }),
      m("ldl", 3.4, B, { lab: "Lab Two" }),
      m("egfr", 90, B, { source: "calculated" }),
    ];
    const r = betweenTests({ from: A, to: B, measurements: ms, protocols: [], isBlood: blood });
    expect(r.labs).toEqual(["Lab One", "Lab Two"]);
    expect(r.fasting).toEqual([{ id: "glucose", before: true, after: false }]);
  });
  it("the same lab in other letters isn't a change", () => {
    const ms = [m("ldl", 3, A, { lab: "Lab One" }), m("ldl", 3, B, { lab: "LAB ONE" })];
    expect(betweenTests({ from: A, to: B, measurements: ms, protocols: [], isBlood: blood }).labs).toBeUndefined();
  });
});

describe("testTogether", () => {
  const def = (id: string, range?: { low?: number; high?: number }, category = "Iron") =>
    ({ id, name: id, category, defaultRanges: range ? [range] : undefined }) as unknown as BiomarkerDef;
  const defs = new Map([
    ["ferritin", def("ferritin", { low: 30 })],
    ["crp_hs", def("crp_hs", { high: 5 })],
    ["transferrin_saturation", def("transferrin_saturation", { low: 20 })],
    ["hemoglobin", def("hemoglobin", { low: 120 })],
    ["waist", def("waist", undefined, "Body")],
  ]);
  const groups = [
    { id: "iron", name: "Iron", markers: ["ferritin", "crp_hs", "transferrin_saturation", "hemoglobin", "waist"], otherTests: [{ name: "TIBC", why: "x" }] },
  ] as unknown as MarkerGroupDef[];
  it("lists the group's blood markers missing from a test with a result outside its range", () => {
    const r = testTogether({ date: A, measurements: [m("ferritin", 12, A), m("hemoglobin", 130, A)], groups, defs, profile: {} });
    expect(r).toEqual([{ markers: ["ferritin"], group: { id: "iron", name: "Iron" }, missing: ["crp_hs", "transferrin_saturation"], otherTests: ["TIBC"] }]);
  });
  it("says nothing when everything is in range or the group was complete", () => {
    expect(testTogether({ date: A, measurements: [m("ferritin", 80, A)], groups, defs, profile: {} })).toEqual([]);
    const all = ["crp_hs", "transferrin_saturation", "hemoglobin"].map((id) => m(id, id === "crp_hs" ? 1 : 130, A));
    expect(testTogether({ date: A, measurements: [m("ferritin", 12, A), ...all], groups, defs, profile: {} })).toEqual([]);
  });
});
