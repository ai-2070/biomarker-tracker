import { FRAMINGHAM_BMI, type HeartAgeInput, heartAge, NORMAL } from "./heartAge";
import { PHENOAGE_WEIGHTS, PHENOAGE_YEARS_PER_UNIT, type PhenoAgeInputs } from "./phenoage";

/**
 * What moved an age estimate, split exactly into its inputs.
 *
 * PhenoAge: written in its stable form, PhenoAge = constant + (weighted sum) / 0.090165, so it is a
 * straight line in each input (CRP in its logarithm). The change between two blood tests is therefore
 * exactly the sum of each input's weight × its change ÷ 0.090165. Nothing is estimated or rounded.
 *
 * Heart age: the Framingham sum is a straight line in the logarithms, so log(heart age) − log(age) is
 * exactly the sum of the factors' parts (blood pressure, BMI, smoking, diabetes against the model's
 * "normal" values). Turned into years with the logarithmic mean of heart age and age (the LMDI method,
 * Ang 2004, DOI 10.1016/j.enpol.2003.10.010), the parts add up exactly to heart age minus age and keep
 * their signs, so a low BMI shows as taking years off.
 */

export type PhenoAgeInput = keyof PhenoAgeInputs;

export interface PhenoAgePart {
  input: PhenoAgeInput;
  from: number;
  to: number;
  /** Years this input moved PhenoAge (positive = older). */
  years: number;
}

export interface PhenoAgeChange {
  /** PhenoAge at the second test minus at the first. Equals the sum of the parts. */
  total: number;
  /** Every input, the largest move first. */
  parts: PhenoAgePart[];
}

/** The input as the formula uses it: CRP enters as ln(mg/dL), the app stores mg/L. */
function term(input: PhenoAgeInput, i: PhenoAgeInputs): number {
  if (input === "crp_hs") {
    if (!(i.crp_hs > 0)) throw new RangeError("CRP must be above 0 to take its logarithm");
    return Math.log(i.crp_hs / 10);
  }
  return i[input];
}

/** Splits the change in PhenoAge between two complete blood tests into the inputs that caused it. */
export function phenoAgeChange(before: PhenoAgeInputs, after: PhenoAgeInputs): PhenoAgeChange {
  const parts = (Object.keys(PHENOAGE_WEIGHTS) as PhenoAgeInput[]).map((input) => ({
    input,
    from: before[input],
    to: after[input],
    years: PHENOAGE_WEIGHTS[input] * (term(input, after) - term(input, before)) * PHENOAGE_YEARS_PER_UNIT,
  }));
  const total = parts.reduce((s, p) => s + p.years, 0);
  return { total, parts: parts.sort((a, b) => Math.abs(b.years) - Math.abs(a.years)) };
}

/**
 * How many years a step in each input moves PhenoAge, from the formula's weights: the same at any
 * starting value, except CRP, where a doubling always adds the same amount.
 */
export const PHENOAGE_STEPS: readonly { input: PhenoAgeInput; step: number; unit: string; years: number }[] = (
  [
    ["albumin", 1, "g/L"],
    ["creatinine", 10, "µmol/L"],
    ["glucose", 1, "mmol/L"],
    ["crp_hs", 2, "times (doubling)"],
    ["lymphocyte_pct", 1, "%"],
    ["mcv", 1, "fL"],
    ["rdw", 1, "%"],
    ["alp", 10, "U/L"],
    ["wbc", 1, "× 10⁹/L"],
    ["age", 1, "year"],
  ] as const
).map(([input, step, unit]) => ({
  input,
  step,
  unit,
  years: PHENOAGE_WEIGHTS[input] * (input === "crp_hs" ? Math.log(step) : step) * PHENOAGE_YEARS_PER_UNIT,
}));

export type HeartFactor = "blood pressure" | "BMI" | "smoking" | "diabetes";

export interface HeartAgePart {
  factor: HeartFactor;
  /** Years this factor adds to heart age (negative = takes off), against the model's normal value. */
  years: number;
}

export interface HeartAgeSplit {
  age: number;
  heartAge: number;
  /** Only factors that differ from normal; they add up to heart age minus age. */
  parts: HeartAgePart[];
}

/** Splits heart age minus age into blood pressure, BMI, smoking and diabetes. */
export function heartAgeSplit(i: HeartAgeInput): HeartAgeSplit {
  const c = FRAMINGHAM_BMI[i.sex];
  const logParts: [HeartFactor, number][] = [
    ["blood pressure", ((i.treatedBp ? c.lnSbpTreated : c.lnSbpUntreated) * Math.log(i.systolic) - c.lnSbpUntreated * Math.log(NORMAL.systolic)) / c.lnAge],
    ["BMI", (c.lnBmi * Math.log(i.bmi / NORMAL.bmi)) / c.lnAge],
    ["smoking", i.smoker ? c.smoker / c.lnAge : 0],
    ["diabetes", i.diabetes ? c.diabetes / c.lnAge : 0],
  ];
  const h = heartAge(i);
  const logGap = Math.log(h) - Math.log(i.age);
  const lmean = Math.abs(logGap) < 1e-12 ? i.age : (h - i.age) / logGap;
  return {
    age: i.age,
    heartAge: h,
    parts: logParts
      .filter(([, l]) => l !== 0)
      .map(([factor, l]) => ({ factor, years: l * lmean }))
      .sort((a, b) => Math.abs(b.years) - Math.abs(a.years)),
  };
}
