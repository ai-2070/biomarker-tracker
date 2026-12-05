import { heartAgeSplit, PHENOAGE_STEPS, phenoAgeChange } from "@bt/shared/core/ageParts";
import { type HeartAgeInput, heartAge } from "@bt/shared/core/heartAge";
import { type PhenoAgeInputs, phenoAge } from "@bt/shared/core/phenoage";
import { describe, expect, it } from "vitest";

const A: PhenoAgeInputs = { albumin: 45, creatinine: 80, glucose: 5.0, crp_hs: 0.8, lymphocyte_pct: 32, mcv: 89, rdw: 12.8, alp: 65, wbc: 5.5, age: 45 };
const B: PhenoAgeInputs = { albumin: 43, creatinine: 92, glucose: 5.6, crp_hs: 3.2, lymphocyte_pct: 27, mcv: 91, rdw: 13.6, alp: 80, wbc: 7.1, age: 46.5 };

describe("phenoAgeChange", () => {
  it("splits the change exactly into its inputs", () => {
    const c = phenoAgeChange(A, B);
    expect(c.total).toBeCloseTo(phenoAge(B) - phenoAge(A), 10);
    expect(c.parts.reduce((s, p) => s + p.years, 0)).toBeCloseTo(phenoAge(B) - phenoAge(A), 10);
    expect(c.parts).toHaveLength(10);
  });

  it("sorts the biggest move first and keeps signs", () => {
    const c = phenoAgeChange(A, B);
    for (let i = 1; i < c.parts.length; i++) expect(Math.abs(c.parts[i - 1]!.years)).toBeGreaterThanOrEqual(Math.abs(c.parts[i]!.years));
    // Albumin fell: its weight is negative, so it added years.
    expect(c.parts.find((p) => p.input === "albumin")!.years).toBeGreaterThan(0);
    // Lymphocytes fell: also added years.
    expect(c.parts.find((p) => p.input === "lymphocyte_pct")!.years).toBeGreaterThan(0);
  });

  it("a change in one input moves PhenoAge by exactly that input's part", () => {
    const glucoseUp = { ...A, glucose: A.glucose + 1 };
    const c = phenoAgeChange(A, glucoseUp);
    expect(c.total).toBeCloseTo(phenoAge(glucoseUp) - phenoAge(A), 10);
    expect(c.parts[0]!.input).toBe("glucose");
    expect(c.parts.slice(1).every((p) => p.years === 0)).toBe(true);
  });

  it("refuses a CRP of 0", () => {
    expect(() => phenoAgeChange({ ...A, crp_hs: 0 }, B)).toThrow(RangeError);
  });
});

describe("PHENOAGE_STEPS", () => {
  it("match the formula: a step moves PhenoAge by the same amount anywhere", () => {
    for (const s of PHENOAGE_STEPS) {
      const after = { ...A, [s.input]: s.input === "crp_hs" ? A.crp_hs * s.step : A[s.input] + s.step };
      expect(phenoAge(after) - phenoAge(A)).toBeCloseTo(s.years, 10);
    }
    expect(PHENOAGE_STEPS.find((s) => s.input === "crp_hs")!.years).toBeCloseTo((0.0954 * Math.log(2)) / 0.090165, 10);
  });
});

describe("heartAgeSplit", () => {
  const base: HeartAgeInput = { sex: "m", age: 52, systolic: 142, treatedBp: false, smoker: true, diabetes: false, bmi: 27.4 };

  it("parts add up exactly to heart age minus age", () => {
    for (const i of [base, { ...base, sex: "f" as const, treatedBp: true, diabetes: true }, { ...base, bmi: 20.1, systolic: 112, smoker: false }]) {
      const s = heartAgeSplit(i);
      expect(s.heartAge).toBeCloseTo(heartAge(i), 10);
      expect(s.parts.reduce((t, p) => t + p.years, 0)).toBeCloseTo(heartAge(i) - i.age, 10);
    }
  });

  it("has no parts with the equation's normal factors (heart age = age)", () => {
    const s = heartAgeSplit({ sex: "f", age: 30, systolic: 125, treatedBp: false, smoker: false, diabetes: false, bmi: 22.5 });
    expect(s.parts).toEqual([]);
    expect(s.heartAge).toBeCloseTo(30, 10);
  });

  it("a lower BMI and blood pressure take years off", () => {
    const s = heartAgeSplit({ ...base, bmi: 20.1, systolic: 112, smoker: false });
    expect(s.parts.every((p) => p.years < 0)).toBe(true);
    expect(s.heartAge).toBeLessThan(base.age);
  });

  it("lists smoking and diabetes only when present", () => {
    const factors = heartAgeSplit(base).parts.map((p) => p.factor);
    expect(factors).toContain("smoking");
    expect(factors).not.toContain("diabetes");
  });
});
