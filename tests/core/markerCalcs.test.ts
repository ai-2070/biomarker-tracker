import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CALC_IDS,
  CALCS,
  calcDisplay,
  calcHistory,
  calculate,
  egfrCreatinine,
  egfrCreatinineCystatin,
  egfrCystatin,
  freeTestosterone,
  homaIr,
  isCalculated,
  resultsByDate,
  withCalculated,
} from "@bt/shared/core/markerCalcs";
import { ageAt } from "@bt/shared/core/phenoageDraws";
import { flagValue, resolveRange } from "@bt/shared/core/trends";
import type { BiomarkerDef, Measurement } from "@bt/shared/core/types";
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

describe("CKD-EPI equations", () => {
  // Values worked out from the published constants (Inker 2021 Table 2; Inker 2012), checked by hand
  // in a separate calculation. Neither paper prints a worked example.
  it("2021 creatinine equation", () => {
    expect(egfrCreatinine(1.0, 50, "f")).toBeCloseTo(68.633, 2);
    expect(egfrCreatinine(1.0, 50, "m")).toBeCloseTo(91.691, 2);
    expect(egfrCreatinine(0.6, 30, "f")).toBeCloseTo(123.758, 2);
    expect(egfrCreatinine(1.5, 70, "m")).toBeCloseTo(49.774, 2);
  });
  it("2021 creatinine–cystatin C equation", () => {
    expect(egfrCreatinineCystatin(1.0, 1.0, 50, "f")).toBeCloseTo(74.036, 2);
    expect(egfrCreatinineCystatin(1.0, 1.0, 50, "m")).toBeCloseTo(88.144, 2);
    expect(egfrCreatinineCystatin(0.6, 0.7, 30, "f")).toBeCloseTo(124.865, 2);
    expect(egfrCreatinineCystatin(1.5, 1.4, 70, "m")).toBeCloseTo(50.323, 2);
  });
  it("2012 cystatin C equation", () => {
    expect(egfrCystatin(1.0, 50, "f")).toBeCloseTo(75.429, 2);
    expect(egfrCystatin(0.7, 30, "m")).toBeCloseTo(126.058, 2);
    expect(egfrCystatin(1.4, 70, "m")).toBeCloseTo(47.781, 2);
  });
  it("is continuous where the exponent changes (creatinine = κ, cystatin C = 0.8)", () => {
    expect(egfrCreatinine(0.9 - 1e-9, 40, "m")).toBeCloseTo(egfrCreatinine(0.9 + 1e-9, 40, "m"), 5);
    expect(egfrCystatin(0.8 - 1e-9, 40, "f")).toBeCloseTo(egfrCystatin(0.8 + 1e-9, 40, "f"), 5);
  });
});

describe("free testosterone (Vermeulen)", () => {
  it("matches the ISSAM calculator's published example", () => {
    // Total 10 nmol/L, SHBG 40 nmol/L, albumin 4.3 g/dL → free 1.7388 × 10⁻¹⁰ mol/L (1.74 %).
    expect(freeTestosterone(10, 40, 43)).toBeCloseTo(0.17388, 4);
  });
  it("more SHBG leaves less free", () => {
    expect(freeTestosterone(15, 60, 43)).toBeLessThan(freeTestosterone(15, 20, 43));
  });
});

describe("HOMA-IR", () => {
  it("is glucose × insulin ÷ 22.5", () => {
    expect(homaIr(5, 9)).toBe(2);
  });
});

describe("calculate", () => {
  const profile = { birthMonth: "1976-06", sex: "m" as const };
  it("works out eGFR from creatinine with age at the test", () => {
    const day = resultsByDate([m("creatinine", 88.42, "2026-06-15")]).get("2026-06-15")!;
    const r = calculate("egfr_cr", "2026-06-15", day, profile);
    expect(r.ok && r.result.age).toBeCloseTo(ageAt("1976-06", "2026-06-15"), 10);
    expect(r.ok && r.result.value).toBeCloseTo(egfrCreatinine(1, ageAt("1976-06", "2026-06-15"), "m"), 6);
  });
  it("says what is missing", () => {
    const day = resultsByDate([m("creatinine", 80, "2026-06-15")]).get("2026-06-15")!;
    expect(calculate("egfr_cr", "2026-06-15", day, {})).toEqual({ ok: false, missing: ["your sex", "your month and year of birth"] });
    expect(calculate("egfr_cr_cys", "2026-06-15", day, profile)).toEqual({ ok: false, missing: ["cystatin C from the same blood test"] });
  });
  it("refuses under 18", () => {
    const day = resultsByDate([m("creatinine", 60, "2020-01-10")]).get("2020-01-10")!;
    expect(calculate("egfr_cr", "2020-01-10", day, { birthMonth: "2005-01", sex: "f" }).ok).toBe(false);
  });
  it("HOMA-IR uses the printed µU/mL, refuses a non-fasting glucose and notes an unknown one", () => {
    const printed = resultsByDate([
      m("glucose", 5, "2026-01-01", { fasted: true }),
      m("insulin", 62.5, "2026-01-01", { originalValue: 9, originalUnit: "µIU/mL" }),
    ]).get("2026-01-01")!;
    const r = calculate("homa_ir", "2026-01-01", printed, {});
    expect(r.ok && r.result.value).toBe(2);
    expect(r.ok && r.result.notes).toEqual([]);
    const pmol = resultsByDate([m("glucose", 5, "2026-01-01"), m("insulin", 62.505, "2026-01-01", { originalUnit: "pmol/L", originalValue: 62.505 })]).get(
      "2026-01-01",
    )!;
    const r2 = calculate("homa_ir", "2026-01-01", pmol, {});
    expect(r2.ok && r2.result.value).toBeCloseTo(2, 6);
    expect(r2.ok && r2.result.notes).toHaveLength(2);
    const fed = resultsByDate([m("glucose", 5, "2026-01-01", { fasted: false }), m("insulin", 62.5, "2026-01-01")]).get("2026-01-01")!;
    expect(calculate("homa_ir", "2026-01-01", fed, {}).ok).toBe(false);
  });
  it("non-HDL is total minus HDL", () => {
    const day = resultsByDate([m("total_cholesterol", 5.2, "2026-01-01"), m("hdl", 1.4, "2026-01-01")]).get("2026-01-01")!;
    const r = calculate("non_hdl_calc", "2026-01-01", day, {});
    expect(r.ok && r.result.value).toBeCloseTo(3.8, 10);
    expect(calcDisplay("non_hdl_calc", 3.8)).toBe("3.80");
  });
  it("marks a result from a bounded input as approximate", () => {
    const day = resultsByDate([m("creatinine", 40, "2026-06-15", { qualifier: "<" })]).get("2026-06-15")!;
    const r = calculate("egfr_cr", "2026-06-15", day, profile);
    expect(r.ok && r.result.approximate).toBe(true);
  });
});

describe("calcHistory", () => {
  it("only uses results from the same blood test", () => {
    const ms = [
      m("testosterone", 18, "2026-01-01"),
      m("shbg", 35, "2026-01-01"),
      m("albumin", 45, "2026-02-01"),
      m("albumin", 44, "2026-03-01"),
      m("testosterone", 17, "2026-03-01"),
      m("shbg", 33, "2026-03-01"),
    ];
    const h = calcHistory("free_testosterone_calc", ms, {});
    expect(h.map((r) => r.date)).toEqual(["2026-03-01"]);
    expect(h[0]!.value).toBeCloseTo(freeTestosterone(17, 33, 44) * 1000, 6);
  });
});

describe("withCalculated", () => {
  const profile = { birthMonth: "1976-06", sex: "f" as const };
  it("adds eGFR only where the lab printed none, preferring creatinine with cystatin C", () => {
    const ms = [
      m("creatinine", 70, "2025-01-10"),
      m("creatinine", 72, "2025-06-10"),
      m("cystatin_c", 0.9, "2025-06-10"),
      m("creatinine", 75, "2026-01-10"),
      m("egfr", 81, "2026-01-10"),
    ];
    const out = withCalculated(ms, profile);
    const calc = out.filter(isCalculated);
    expect(calc.map((x) => [x.date, x.id.split(":")[1]])).toEqual([
      ["2025-01-10", "egfr_cr"],
      ["2025-06-10", "egfr_cr_cys"],
    ]);
    expect(calc.every((x) => x.biomarkerId === "egfr" && x.source === "calculated" && Number.isInteger(x.value))).toBe(true);
    expect(out.filter((x) => !isCalculated(x))).toEqual(ms);
  });
  it("adds nothing without sex or birth month", () => {
    expect(withCalculated([m("creatinine", 70, "2025-01-10")], {}).some(isCalculated)).toBe(false);
  });
  it("a creatinine below a limit gives an eGFR above the result", () => {
    const out = withCalculated([m("creatinine", 40, "2025-01-10", { qualifier: "<" })], profile);
    expect(out.find(isCalculated)!.qualifier).toBe(">");
  });
  it("adds non-HDL where the lab printed none, rounded to 0.01, with no sex or age needed", () => {
    const ms = [
      m("total_cholesterol", 5.6, "2025-01-10"),
      m("hdl", 1.43, "2025-01-10"),
      m("total_cholesterol", 5.0, "2026-01-10"),
      m("hdl", 1.2, "2026-01-10"),
      m("non_hdl_cholesterol", 3.81, "2026-01-10"),
      m("total_cholesterol", 4.8, "2026-06-10"),
    ];
    const calc = withCalculated(ms, {}).filter(isCalculated);
    expect(calc).toHaveLength(1);
    expect(calc[0]).toMatchObject({
      biomarkerId: "non_hdl_cholesterol",
      date: "2025-01-10",
      value: 4.17,
      source: "calculated",
      id: "calculated:non_hdl_calc:2025-01-10",
    });
  });
  it("an HDL below a limit gives a non-HDL above the result; limits pulling both ways give none", () => {
    const up = withCalculated([m("total_cholesterol", 5, "2025-01-10"), m("hdl", 0.3, "2025-01-10", { qualifier: "<" })], {});
    expect(up.find(isCalculated)!.qualifier).toBe(">");
    const both = withCalculated([m("total_cholesterol", 5, "2025-01-10", { qualifier: "<" }), m("hdl", 0.3, "2025-01-10", { qualifier: "<" })], {});
    expect(both.some(isCalculated)).toBe(false);
  });
});

describe("CALCS", () => {
  it("every calculation has a source, and all but HOMA-IR are flagged", () => {
    for (const id of CALC_IDS) {
      expect(CALCS[id].sources.length).toBeGreaterThan(0);
      expect(CALCS[id].flagged).toBe(id !== "homa_ir");
    }
  });
});

describe("ranges for calculated values only", () => {
  const def = {
    id: "x",
    defaultRanges: [
      { low: 10, sex: "m", calculatedOnly: true },
      { low: 1, high: 2, sex: "f", calculatedOnly: true },
    ],
  } as unknown as BiomarkerDef;
  it("apply to the app's calculated values and never to lab results", () => {
    expect(resolveRange(def, { date: "2025-01-01", source: "calculated" }, { sex: "m" })).toMatchObject({ low: 10, source: "default" });
    expect(resolveRange(def, { date: "2025-01-01", source: "pdf" }, { sex: "m" })).toBeUndefined();
    expect(resolveRange(def, { date: "2025-01-01" }, { sex: "f" })).toBeUndefined();
  });
  it("a lab's printed range still wins", () => {
    expect(resolveRange(def, { source: "calculated", labRange: { low: 3 } }, { sex: "m" })).toMatchObject({ low: 3, source: "lab" });
  });
  it("a calculated value uses plain ranges when the marker has no calculated-only ones", () => {
    const plain = { id: "y", defaultRanges: [{ high: 3.8 }] } as unknown as BiomarkerDef;
    expect(resolveRange(plain, { source: "calculated" })).toMatchObject({ high: 3.8 });
  });
});

describe("calculated free testosterone in the results", () => {
  const day = (d: string, tt: number, extra: Partial<Measurement> = {}) => [m("testosterone", tt, d, extra), m("shbg", 40, d), m("albumin", 43, d)];
  it("is added where the lab printed none, in pmol/L, whole", () => {
    const ms = [...day("2025-01-10", 10), ...day("2025-06-10", 12), m("free_testosterone", 250, "2025-06-10")];
    const calc = withCalculated(ms, {}).filter(isCalculated);
    expect(calc).toHaveLength(1);
    expect(calc[0]).toMatchObject({ biomarkerId: "free_testosterone", date: "2025-01-10", value: 174, originalUnit: "pmol/L" });
  });
  it("a total testosterone below a limit gives a free one below the result", () => {
    expect(withCalculated(day("2025-01-10", 0.5, { qualifier: "<" }), {}).find(isCalculated)!.qualifier).toBe("<");
  });
});

describe("free testosterone range", () => {
  const def = JSON.parse(readFileSync(join(__dirname, "..", "..", "knowledge", "biomarkers", "free_testosterone.json"), "utf8")) as BiomarkerDef;
  const man = { sex: "m" as const, birthMonth: "1970-01" };
  it("flags a man's calculated value below 220 pmol/L only", () => {
    expect(flagValue(200, resolveRange(def, { date: "2025-01-01", source: "calculated" }, man))).toBe("low");
    expect(flagValue(240, resolveRange(def, { date: "2025-01-01", source: "calculated" }, man))).toBe("normal");
  });
  it("never judges a lab's own result, a woman's, or someone whose sex isn't known", () => {
    expect(resolveRange(def, { date: "2025-01-01", source: "pdf" }, man)).toBeUndefined();
    expect(resolveRange(def, { date: "2025-01-01", source: "calculated" }, { ...man, sex: "f" })).toBeUndefined();
    expect(resolveRange(def, { date: "2025-01-01", source: "calculated" }, { birthMonth: "1970-01" })).toBeUndefined();
  });
});
