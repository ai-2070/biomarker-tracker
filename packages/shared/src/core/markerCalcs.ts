import { ageAt, isBirthMonth } from "./phenoageDraws";
import { sortByDate } from "./trends";
import type { Citation, Measurement, Profile } from "./types";

/**
 * Calculations medicine already uses, worked out from results of one blood test (the user's choice,
 * 2026-12-05: eGFR, free testosterone, HOMA-IR and non-HDL; not FIB-4). Never stored: recomputed from
 * the saved results whenever they change, and always labelled as worked out by the app. A value the
 * lab printed itself always wins on its date.
 *
 * eGFR, free testosterone and non-HDL are flagged (`flagged`): they are the same numbers labs print and
 * flag, checked against their markers' ranges (the user's decisions, 2026-12-05): non-HDL's 3.8 mmol/L
 * matches LDL's 3.0; free testosterone uses a range for calculated values only (men below 220 pmol/L,
 * EMAS, Vermeulen like the app), never on a lab's own result. HOMA-IR has no agreed cut-off.
 */

export const CALC_IDS = ["egfr_cr", "egfr_cys", "egfr_cr_cys", "free_testosterone_calc", "homa_ir", "non_hdl_calc"] as const;
export type CalcId = (typeof CALC_IDS)[number];

export interface CalcDef {
  id: CalcId;
  name: string;
  /** For tight places: "eGFR (creatinine)". */
  short: string;
  unit: string;
  /** Marker ids that must come from the same blood test. */
  inputs: string[];
  needsAge: boolean;
  needsSex: boolean;
  /** The marker this calculation is an estimate of, when the app has one. */
  equals?: string;
  /** Added to the person's results and flagged like that marker's results (eGFR, free testosterone, non-HDL). */
  flagged: boolean;
  /** The formula in words, as printed in its paper. */
  formula: string;
  /** What it means and its limits, plain. */
  about: string;
  sources: Citation[];
}

/* ---------------- eGFR (CKD-EPI) ---------------- */

const CREATININE_UMOL_PER_MGDL = 88.42;

/** CKD-EPI 2021 creatinine equation without race (Inker et al., NEJM 2021). Creatinine in mg/dL. */
export function egfrCreatinine(scrMgDl: number, age: number, sex: "m" | "f"): number {
  const k = sex === "f" ? 0.7 : 0.9;
  const a = sex === "f" ? -0.241 : -0.302;
  const r = scrMgDl / k;
  return 142 * Math.min(r, 1) ** a * Math.max(r, 1) ** -1.2 * 0.9938 ** age * (sex === "f" ? 1.012 : 1);
}

/** CKD-EPI 2012 cystatin C equation (Inker et al., NEJM 2012). Cystatin C in mg/L. */
export function egfrCystatin(scys: number, age: number, sex: "m" | "f"): number {
  const r = scys / 0.8;
  return 133 * Math.min(r, 1) ** -0.499 * Math.max(r, 1) ** -1.328 * 0.996 ** age * (sex === "f" ? 0.932 : 1);
}

/** CKD-EPI 2021 creatinine–cystatin C equation without race (Inker et al., NEJM 2021). */
export function egfrCreatinineCystatin(scrMgDl: number, scys: number, age: number, sex: "m" | "f"): number {
  const k = sex === "f" ? 0.7 : 0.9;
  const a = sex === "f" ? -0.219 : -0.144;
  const r = scrMgDl / k;
  const c = scys / 0.8;
  return 135 * Math.min(r, 1) ** a * Math.max(r, 1) ** -0.544 * Math.min(c, 1) ** -0.323 * Math.max(c, 1) ** -0.778 * 0.9961 ** age * (sex === "f" ? 0.963 : 1);
}

/* ---------------- Free testosterone (Vermeulen 1999) ---------------- */

/** Association constants (L/mol) and the albumin molar mass used to turn g/L into mol/L. */
export const VERMEULEN = { kShbg: 1e9, kAlbumin: 3.6e4, albuminGPerMol: 69_000 } as const;

/**
 * Free testosterone (nmol/L) from total testosterone and SHBG (nmol/L) and albumin (g/L), solving the
 * mass-action equations: Kshbg·N·FT² + (N + Kshbg·(SHBG − TT))·FT − TT = 0, N = 1 + Kalb·[albumin].
 */
export function freeTestosterone(ttNmol: number, shbgNmol: number, albuminGL: number): number {
  const tt = ttNmol * 1e-9;
  const shbg = shbgNmol * 1e-9;
  const n = 1 + VERMEULEN.kAlbumin * (albuminGL / VERMEULEN.albuminGPerMol);
  const a = VERMEULEN.kShbg * n;
  const b = n + VERMEULEN.kShbg * (shbg - tt);
  const ft = (-b + Math.sqrt(b * b + 4 * a * tt)) / (2 * a);
  return ft * 1e9;
}

/* ---------------- HOMA-IR (Matthews 1985) ---------------- */

/** Insulin pmol/L per µU/mL, the app's own conversion (insulin.json). */
export const INSULIN_PMOL_PER_MICROUNIT = 6.945;
const MICROUNIT_UNITS = /^(µ|u|m)i?u\/(ml|l)$/i;

export function homaIr(glucoseMmol: number, insulinMicroU: number): number {
  return (glucoseMmol * insulinMicroU) / 22.5;
}

/* ---------------- Definitions ---------------- */

const INKER_2021: Citation = {
  pmid: "34554658",
  doi: "10.1056/NEJMoa2102953",
  title: "New Creatinine- and Cystatin C-Based Equations to Estimate GFR without Race.",
  year: 2021,
  studyType: "observational",
};
const INKER_2012: Citation = {
  pmid: "22762315",
  doi: "10.1056/NEJMoa1114248",
  title: "Estimating glomerular filtration rate from serum creatinine and cystatin C.",
  year: 2012,
  studyType: "observational",
};
const KDIGO_2024: Citation = {
  pmid: "38490803",
  doi: "10.1016/j.kint.2023.10.018",
  title: "KDIGO 2024 Clinical Practice Guideline for the Evaluation and Management of Chronic Kidney Disease.",
  year: 2024,
  studyType: "guideline",
};
const VERMEULEN_1999: Citation = {
  pmid: "10523012",
  doi: "10.1210/jcem.84.10.6079",
  title: "A critical evaluation of simple methods for the estimation of free testosterone in serum.",
  year: 1999,
  studyType: "observational",
};
const MATTHEWS_1985: Citation = {
  pmid: "3899825",
  doi: "10.1007/BF00280883",
  title: "Homeostasis model assessment: insulin resistance and beta-cell function from fasting plasma glucose and insulin concentrations in man.",
  year: 1985,
  studyType: "observational",
};

const EGFR_ABOUT =
  "eGFR estimates how much blood the kidneys filter each minute, scaled to an average body size. It is an estimate from a blood test, not a measurement of the kidneys, and is meant for adults. A single low value can be temporary (dehydration, a recent illness, a large meat meal); doctors look for a low value lasting more than 3 months.";

export const CALCS: Readonly<Record<CalcId, CalcDef>> = {
  egfr_cr: {
    id: "egfr_cr",
    name: "eGFR from creatinine (CKD-EPI 2021)",
    short: "eGFR (creatinine)",
    unit: "mL/min/1.73m²",
    inputs: ["creatinine"],
    needsAge: true,
    needsSex: true,
    equals: "egfr",
    flagged: true,
    formula:
      "142 × min(Scr/κ, 1)^α × max(Scr/κ, 1)^−1.200 × 0.9938^age × 1.012 if female; Scr = creatinine in mg/dL, κ 0.7 (women) or 0.9 (men), α −0.241 (women) or −0.302 (men)",
    about: `${EGFR_ABOUT} Creatinine comes from muscle, so this one reads low in very muscular people and in people taking creatine, and high in people with little muscle.`,
    sources: [INKER_2021],
  },
  egfr_cys: {
    id: "egfr_cys",
    name: "eGFR from cystatin C (CKD-EPI 2012)",
    short: "eGFR (cystatin C)",
    unit: "mL/min/1.73m²",
    inputs: ["cystatin_c"],
    needsAge: true,
    needsSex: true,
    equals: "egfr",
    flagged: true,
    formula: "133 × min(Scys/0.8, 1)^−0.499 × max(Scys/0.8, 1)^−1.328 × 0.996^age × 0.932 if female; Scys = cystatin C in mg/L",
    about: `${EGFR_ABOUT} Cystatin C depends much less on muscle than creatinine, so it helps when muscle mass or creatine could mislead. The equation expects a lab method standardised to the international reference material.`,
    sources: [INKER_2012],
  },
  egfr_cr_cys: {
    id: "egfr_cr_cys",
    name: "eGFR from creatinine and cystatin C (CKD-EPI 2021)",
    short: "eGFR (both)",
    unit: "mL/min/1.73m²",
    inputs: ["creatinine", "cystatin_c"],
    needsAge: true,
    needsSex: true,
    equals: "egfr",
    flagged: true,
    formula:
      "135 × min(Scr/κ, 1)^α × max(Scr/κ, 1)^−0.544 × min(Scys/0.8, 1)^−0.323 × max(Scys/0.8, 1)^−0.778 × 0.9961^age × 0.963 if female; κ 0.7 (women) or 0.9 (men), α −0.219 (women) or −0.144 (men)",
    about: `${EGFR_ABOUT} Kidney guidelines (KDIGO 2024) recommend the equation with both when the creatinine one is less accurate and the result matters for a decision.`,
    sources: [INKER_2021, KDIGO_2024],
  },
  free_testosterone_calc: {
    id: "free_testosterone_calc",
    name: "Calculated free testosterone (Vermeulen)",
    short: "Free testosterone (calc.)",
    unit: "pmol/L",
    inputs: ["testosterone", "shbg", "albumin"],
    needsAge: false,
    needsSex: false,
    equals: "free_testosterone",
    flagged: true,
    formula: "solves the binding of testosterone to SHBG (K = 1 × 10⁹ L/mol) and albumin (K = 3.6 × 10⁴ L/mol) for the part that is free",
    about:
      "Most testosterone in blood is bound to SHBG or albumin, and only a small part is free. This works out the free part from total testosterone, SHBG and albumin. In its study the calculated values were almost identical to the reference method (equilibrium dialysis), except in pregnancy, when it reads too low. Different labs' testosterone and SHBG methods give somewhat different results. For men the app shows a result below 220 pmol/L as low: the limit of the European Male Ageing Study, which calculated free testosterone the same way, below which men reported more sexual and physical symptoms. It is a limit used with symptoms, not a diagnosis, and there is no upper limit. Women's results aren't flagged: no study gives a comparable range for women.",
    sources: [
      VERMEULEN_1999,
      {
        pmid: "20554979",
        doi: "10.1056/NEJMoa0911101",
        title: "Identification of late-onset hypogonadism in middle-aged and elderly men.",
        year: 2010,
        studyType: "observational",
        n: 3369,
      },
      {
        pmid: "26909800",
        doi: "10.1210/jc.2015-4106",
        title: "Low Free Testosterone Is Associated with Hypogonadal Signs and Symptoms in Men with Normal Total Testosterone.",
        year: 2016,
        studyType: "observational",
        n: 3334,
      },
    ],
  },
  homa_ir: {
    id: "homa_ir",
    name: "HOMA-IR (insulin resistance)",
    short: "HOMA-IR",
    unit: "",
    inputs: ["glucose", "insulin"],
    needsAge: false,
    needsSex: false,
    flagged: false,
    formula: "fasting glucose (mmol/L) × fasting insulin (µU/mL) ÷ 22.5",
    about:
      "A rough index of how hard the body has to work to keep fasting blood sugar steady: higher means more insulin was needed for the same sugar. It needs a fasting sample. There is no agreed cut-off, results differ between insulin lab methods and populations, so the app shows the number without a flag. It is most useful for watching your own results over time with the same lab.",
    sources: [MATTHEWS_1985],
  },
  non_hdl_calc: {
    id: "non_hdl_calc",
    name: "Non-HDL cholesterol (calculated)",
    short: "Non-HDL (calc.)",
    unit: "mmol/L",
    inputs: ["total_cholesterol", "hdl"],
    needsAge: false,
    needsSex: false,
    equals: "non_hdl_cholesterol",
    flagged: true,
    formula: "total cholesterol − HDL cholesterol",
    about:
      "All the cholesterol carried by particles that can build up in artery walls (LDL and others), not only LDL. The app checks it against 3.8 mmol/L, the European goal for people at low risk, which matches LDL's 3.0 mmol/L. Targets depend on a person's overall heart risk, which a doctor works out: people at higher risk are often advised to aim much lower.",
    sources: [
      {
        pmid: "31504418",
        doi: "10.1093/eurheartj/ehz455",
        title: "2019 ESC/EAS Guidelines for the management of dyslipidaemias: lipid modification to reduce cardiovascular risk.",
        year: 2020,
        studyType: "guideline",
      },
    ],
  },
};

/** A calculated value rounded as labs print it: eGFR and free testosterone whole, HOMA-IR to 0.1, non-HDL to 0.01. */
export function calcDisplay(id: CalcId, v: number): string {
  if (id === "homa_ir") return v.toFixed(1);
  if (id === "non_hdl_calc") return v.toFixed(2);
  return String(Math.round(v));
}

/* ---------------- Working them out from results ---------------- */

export interface CalcInputUsed {
  biomarkerId: string;
  measurementId: string;
  /** Canonical unit. */
  value: number;
  qualifier?: "<" | ">";
}

export interface CalcResult {
  id: CalcId;
  date: string;
  value: number;
  inputs: CalcInputUsed[];
  age?: number;
  sex?: "m" | "f";
  /** An input was a limit ("<0.1"): the real result is somewhere around this. */
  approximate: boolean;
  notes: string[];
}

export type CalcAttempt = { ok: true; result: CalcResult } | { ok: false; missing: string[] };

const NAMES: Record<string, string> = {
  creatinine: "creatinine",
  cystatin_c: "cystatin C",
  testosterone: "total testosterone",
  shbg: "SHBG",
  albumin: "albumin",
  glucose: "fasting glucose",
  insulin: "insulin",
  total_cholesterol: "total cholesterol",
  hdl: "HDL cholesterol",
};

/** One blood test's results by marker (the later persisted save wins, as for PhenoAge). */
export function resultsByDate(measurements: readonly Measurement[]): Map<string, Map<string, Measurement>> {
  const out = new Map<string, Map<string, Measurement>>();
  for (const m of sortByDate(measurements)) {
    const day = out.get(m.date) ?? new Map<string, Measurement>();
    day.set(m.biomarkerId, m);
    out.set(m.date, day);
  }
  return out;
}

/** Works out one calculation from one blood test's results, or says what is missing. */
export function calculate(id: CalcId, date: string, day: ReadonlyMap<string, Measurement>, profile: Pick<Profile, "birthMonth" | "sex">): CalcAttempt {
  const def = CALCS[id];
  const missing = def.inputs.filter((k) => !day.has(k)).map((k) => `${NAMES[k] ?? k} from the same blood test`);
  if (def.needsSex && !profile.sex) missing.push("your sex");
  if (def.needsAge && !(profile.birthMonth && isBirthMonth(profile.birthMonth))) missing.push("your month and year of birth");
  if (missing.length) return { ok: false, missing };
  const age = def.needsAge ? ageAt(profile.birthMonth!, date) : undefined;
  if (age !== undefined && age < 18) return { ok: false, missing: ["an age of 18 or over (the equations are for adults)"] };
  const m = (k: string) => day.get(k)!;
  const notes: string[] = [];
  const v = (k: string) => m(k).value;
  if (def.inputs.some((k) => !(v(k) > 0))) return { ok: false, missing: ["results above 0"] };
  const sex = profile.sex;
  let value: number;
  switch (id) {
    case "egfr_cr":
      value = egfrCreatinine(v("creatinine") / CREATININE_UMOL_PER_MGDL, age!, sex!);
      break;
    case "egfr_cys":
      value = egfrCystatin(v("cystatin_c"), age!, sex!);
      break;
    case "egfr_cr_cys":
      value = egfrCreatinineCystatin(v("creatinine") / CREATININE_UMOL_PER_MGDL, v("cystatin_c"), age!, sex!);
      break;
    case "free_testosterone_calc":
      // Free testosterone in nmol/L, shown in pmol/L like the marker.
      value = freeTestosterone(v("testosterone"), v("shbg"), v("albumin")) * 1000;
      break;
    case "homa_ir": {
      const g = m("glucose");
      if (g.fasted === false) return { ok: false, missing: ["a fasting glucose (this one is marked not fasting)"] };
      if (g.fasted === undefined) notes.push("The glucose isn't marked as fasting. HOMA-IR is only meaningful on a fasting sample.");
      const ins = m("insulin");
      // Use the number as printed when the lab reported µU/mL (or mU/L): no conversion factor needed.
      const microU = MICROUNIT_UNITS.test(ins.originalUnit.replace(/\s/g, "")) ? ins.originalValue : ins.value / INSULIN_PMOL_PER_MICROUNIT;
      if (!MICROUNIT_UNITS.test(ins.originalUnit.replace(/\s/g, "")))
        notes.push(`Insulin was reported in ${ins.originalUnit}; it was turned into µU/mL with the factor 6.945, and labs use slightly different factors.`);
      value = homaIr(g.value, microU);
      break;
    }
    case "non_hdl_calc":
      value = v("total_cholesterol") - v("hdl");
      if (!(value > 0)) return { ok: false, missing: ["an HDL lower than the total cholesterol"] };
      break;
  }
  const inputs = def.inputs.map((k) => {
    const x = m(k);
    return { biomarkerId: k, measurementId: x.id, value: x.value, ...(x.qualifier ? { qualifier: x.qualifier } : {}) };
  });
  const approximate = inputs.some((i) => i.qualifier);
  if (approximate) notes.push('An input was reported as a limit (such as "<0.5"), so the result is approximate.');
  return { ok: true, result: { id, date, value, inputs, ...(age !== undefined ? { age } : {}), ...(sex && def.needsSex ? { sex } : {}), approximate, notes } };
}

/** Every blood test where a calculation can be worked out, oldest first. */
export function calcHistory(id: CalcId, measurements: readonly Measurement[], profile: Pick<Profile, "birthMonth" | "sex">): CalcResult[] {
  const out: CalcResult[] = [];
  for (const [date, day] of [...resultsByDate(measurements)].sort(([a], [b]) => a.localeCompare(b))) {
    if (!CALCS[id].inputs.every((k) => day.has(k))) continue;
    const r = calculate(id, date, day, profile);
    if (r.ok) out.push(r.result);
  }
  return out;
}

/** What a calculation still needs for the latest test that has any of its inputs, or undefined if nothing is missing. */
export function calcMissing(id: CalcId, measurements: readonly Measurement[], profile: Pick<Profile, "birthMonth" | "sex">): string[] | undefined {
  const dates = [...resultsByDate(measurements)].filter(([, day]) => CALCS[id].inputs.some((k) => day.has(k))).sort(([a], [b]) => a.localeCompare(b));
  const last = dates.at(-1);
  if (!last) return undefined;
  const r = calculate(id, last[0], last[1], profile);
  return r.ok ? undefined : r.missing;
}

/** The id calculated rows get, so they can never be mistaken for saved ones. */
export const calculatedId = (id: CalcId, date: string) => `calculated:${id}:${date}`;
export const isCalculated = (m: Pick<Measurement, "id">) => m.id.startsWith("calculated:");

/** Markers that get the app's calculated values in the results (eGFR, free testosterone, non-HDL). */
export const CALCULATED_MARKERS: ReadonlySet<string> = new Set(CALC_IDS.filter((c) => CALCS[c].flagged).map((c) => CALCS[c].equals!));

/** Which way each input moves the result (+1 rises with it), to carry a limit ("<0.1") through. */
const DIRECTION: Readonly<Record<CalcId, Readonly<Record<string, 1 | -1>>>> = {
  egfr_cr: { creatinine: -1 },
  egfr_cys: { cystatin_c: -1 },
  egfr_cr_cys: { creatinine: -1, cystatin_c: -1 },
  free_testosterone_calc: { testosterone: 1, shbg: -1, albumin: -1 },
  homa_ir: { glucose: 1, insulin: 1 },
  non_hdl_calc: { total_cholesterol: 1, hdl: -1 },
};

/**
 * Calculations added to the person's results, each list in order of preference: eGFR from creatinine
 * and cystatin C together when both were measured (kidney guidelines' choice for confirming), otherwise
 * from whichever was. Only those with a range (`flagged`).
 */
const ADDED_TO_RESULTS: readonly (readonly CalcId[])[] = [["egfr_cr_cys", "egfr_cr", "egfr_cys"], ["free_testosterone_calc"], ["non_hdl_calc"]];

const listNames = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
 * The person's results plus the calculations that have a range, worked out by the app on every blood
 * test where the lab didn't print that marker (never stored, `source: "calculated"`): eGFR, calculated
 * free testosterone and non-HDL cholesterol. A limit on an input carries through to the result; limits
 * pulling opposite ways give no result.
 */
export function withCalculated(measurements: readonly Measurement[], profile: Pick<Profile, "birthMonth" | "sex">): Measurement[] {
  const extra: Measurement[] = [];
  for (const [date, day] of resultsByDate(measurements)) {
    for (const choices of ADDED_TO_RESULTS) {
      const id = choices.find((c) => CALCS[c].flagged && CALCS[c].inputs.every((k) => day.has(k)));
      if (!id || day.has(CALCS[id].equals!)) continue;
      const r = calculate(id, date, day, profile);
      if (!r.ok) continue;
      const ways = new Set(r.result.inputs.filter((i) => i.qualifier).map((i) => ((i.qualifier === "<") === (DIRECTION[id][i.biomarkerId] === 1) ? "<" : ">")));
      if (ways.size > 1) continue;
      const value = Number(calcDisplay(id, r.result.value));
      extra.push({
        id: calculatedId(id, date),
        biomarkerId: CALCS[id].equals!,
        value,
        originalValue: value,
        originalUnit: CALCS[id].unit,
        date,
        source: "calculated",
        note: `Calculated by the app: ${CALCS[id].name}, from your ${listNames(CALCS[id].inputs.map((k) => NAMES[k] ?? k))} on this date.`,
        ...(ways.size ? { qualifier: [...ways][0] as "<" | ">" } : {}),
      });
    }
  }
  return extra.length ? [...measurements, ...extra] : [...measurements];
}
