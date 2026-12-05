import modulesFiles from "virtual:knowledge/biomarkers";
import evidenceModulesFiles from "virtual:knowledge/evidence";
import fitnessModulesFiles from "virtual:knowledge/fitness";
import comparisonModulesFiles from "virtual:knowledge/food-comparison";
import groupModulesFiles from "virtual:knowledge/groups";
import lifestyleModulesFiles from "virtual:knowledge/lifestyle";
import nutrientModulesFiles from "virtual:knowledge/nutrients";
import wholeFoodModulesFiles from "virtual:knowledge/wholefoods";
import { type ClockFile, validateClockFile } from "@bt/shared/core/clocks";
import { validateEvidenceClaim } from "@bt/shared/core/evidence";
import { type FitnessTestDef, validateFitnessTest } from "@bt/shared/core/fitnessTests";
import { type ComparisonTopicFile, TOPICS, validateComparisonTopic } from "@bt/shared/core/foodComparison";
import { CATEGORY_ORDER, validateBiomarkerDef } from "@bt/shared/core/knowledge";
import { type LifestyleDef, validateLifestyleDef } from "@bt/shared/core/lifestyle";
import { type MarkerGroupDef, validateMarkerGroup } from "@bt/shared/core/markerGroups";
import { type NutrientDef, validateNutrientDef } from "@bt/shared/core/nutrients";
import { PHENOAGE_GAP_DEF, PHENOAGE_GAP_ID } from "@bt/shared/core/phenoageWatch";
import { type PretestKnowledge, validatePretest } from "@bt/shared/core/pretest";
import type { BiomarkerDef, EvidenceClaim, FoodTable } from "@bt/shared/core/types";
import { validateWholeFoodDef, type WholeFoodDef } from "@bt/shared/core/wholeFoods";
import foodTable from "../../../../knowledge/foods/cofid-foods.json";
import pretestFile from "../../../../knowledge/pretest/notes.json";
import { lowerFirst } from "./format";

// Bundled at build time; nothing is fetched at runtime. One module per folder (apps/web/knowledgeFolders.ts):
// in dev, an address per file let tracker blockers block files by name.
const modules: Record<string, unknown> = modulesFiles;

function load(): BiomarkerDef[] {
  const out: BiomarkerDef[] = [];
  for (const [path, json] of Object.entries(modules)) {
    const errors = validateBiomarkerDef(json);
    if (errors.length > 0) {
      // Tests catch this before release; skip the entry rather than crash the app.
      console.error(`Invalid knowledge file ${path}:`, errors);
      continue;
    }
    out.push(json as BiomarkerDef);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export const BIOMARKERS: readonly BiomarkerDef[] = load();
export const BIOMARKER_MAP: ReadonlyMap<string, BiomarkerDef> = new Map(BIOMARKERS.map((d) => [d.id, d]));

export { CATEGORY_ORDER };

// Markers read together (iron with CRP, thyroid hormones…), in a fixed order for lists.
const GROUP_ORDER = [
  "blood_count",
  "iron",
  "b12_folate",
  "inflammation",
  "kidneys",
  "liver",
  "blood_sugar",
  "blood_fats",
  "waist_and_metabolism",
  "thyroid",
  "sex_hormones",
  "bone_minerals",
];
const groupModules: Record<string, unknown> = groupModulesFiles;
const MARKER_IDS = new Set(BIOMARKERS.map((d) => d.id));
export const MARKER_GROUPS: readonly MarkerGroupDef[] = Object.entries(groupModules)
  .filter(([path, json]) => {
    const errors = validateMarkerGroup(json, MARKER_IDS);
    if (errors.length > 0) console.error(`Invalid knowledge file ${path}:`, errors);
    return errors.length === 0;
  })
  .map(([, json]) => json as MarkerGroupDef)
  .sort((a, b) => (GROUP_ORDER.indexOf(a.id) + 1 || 99) - (GROUP_ORDER.indexOf(b.id) + 1 || 99) || a.name.localeCompare(b.name));
export const MARKER_GROUP_MAP: ReadonlyMap<string, MarkerGroupDef> = new Map(MARKER_GROUPS.map((g) => [g.id, g]));

/** Body measurements (weight, waist, blood pressure…) are markers too, but not blood tests. */
export const isBodyMarker = (def: BiomarkerDef): boolean => def.category === "Body";
export const BLOOD_MARKERS: readonly BiomarkerDef[] = BIOMARKERS.filter((d) => !isBodyMarker(d));
export const BODY_MARKERS: readonly BiomarkerDef[] = BIOMARKERS.filter(isBodyMarker);
/** Only blood test results (or only body measurements) of a list. */
export const bloodOnly = <T extends { biomarkerId: string }>(ms: readonly T[]): T[] => ms.filter((m) => BIOMARKER_MAP.get(m.biomarkerId)?.category !== "Body");
export const bodyOnly = <T extends { biomarkerId: string }>(ms: readonly T[]): T[] => ms.filter((m) => BIOMARKER_MAP.get(m.biomarkerId)?.category === "Body");

/** "Haemoglobin A1c (HbA1c)" — full name with the abbreviation explained once. */
export function fullName(def: BiomarkerDef): string {
  return def.abbreviation ? `${def.name} (${def.abbreviation})` : def.name;
}

/**
 * The name for use inside a sentence: "ferritin", "vitamin D (25-OH)", but
 * "LDL cholesterol" and "C-reactive protein" keep their capitals.
 */
export function nameInSentence(def: BiomarkerDef): string {
  return lowerFirst(def.name);
}

/** Short label for lists: the abbreviation when there is one. */
export function shortName(def: BiomarkerDef): string {
  return def.abbreviation ?? def.name;
}

// Evidence claims and food composition data (bundled, nothing fetched)

const evidenceModules: Record<string, unknown> = evidenceModulesFiles;

function loadEvidence(): EvidenceClaim[] {
  const out: EvidenceClaim[] = [];
  for (const [path, json] of Object.entries(evidenceModules)) {
    const errors = validateEvidenceClaim(json);
    if (errors.length > 0) {
      console.error(`Invalid evidence file ${path}:`, errors);
      continue;
    }
    out.push(json as EvidenceClaim);
  }
  return out;
}

export const EVIDENCE: readonly EvidenceClaim[] = loadEvidence();
export const FOODS: FoodTable = foodTable as FoodTable;

// Vitamins and minerals (Supplementation): research-based, bundled like the markers.
const nutrientModules: Record<string, unknown> = nutrientModulesFiles;

function loadNutrients(): NutrientDef[] {
  const out: NutrientDef[] = [];
  for (const [path, json] of Object.entries(nutrientModules)) {
    const errors = validateNutrientDef(json);
    if (errors.length > 0) {
      console.error(`Invalid knowledge file ${path}:`, errors);
      continue;
    }
    out.push(json as NutrientDef);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

export const NUTRIENTS: readonly NutrientDef[] = loadNutrients();

// Lifestyle (walking, sauna, red light, sleep, cold water…): research-based, with visuals from the studies.
const lifestyleModules: Record<string, unknown> = lifestyleModulesFiles;
export const LIFESTYLE: readonly LifestyleDef[] = Object.entries(lifestyleModules)
  .filter(([path, json]) => {
    const errors = validateLifestyleDef(json);
    if (errors.length > 0) console.error(`Invalid knowledge file ${path}:`, errors);
    return errors.length === 0;
  })
  .map(([, json]) => json as LifestyleDef)
  .sort((a, b) => a.name.localeCompare(b.name));
export const LIFESTYLE_MAP: ReadonlyMap<string, LifestyleDef> = new Map(LIFESTYLE.map((l) => [l.id, l]));

// Whole foods (olive oil, blueberries, ginger…): research on eating the food itself.
const wholeFoodModules: Record<string, unknown> = wholeFoodModulesFiles;
export const WHOLE_FOODS: readonly WholeFoodDef[] = Object.entries(wholeFoodModules)
  .filter(([path, json]) => {
    const errors = validateWholeFoodDef(json);
    if (errors.length > 0) console.error(`Invalid knowledge file ${path}:`, errors);
    return errors.length === 0;
  })
  .map(([, json]) => json as WholeFoodDef)
  .sort((a, b) => a.name.localeCompare(b.name));
export const WHOLE_FOOD_MAP: ReadonlyMap<string, WholeFoodDef> = new Map(WHOLE_FOODS.map((f) => [f.id, f]));
export const NUTRIENT_MAP: ReadonlyMap<string, NutrientDef> = new Map(NUTRIENTS.map((n) => [n.id, n]));

// Fitness tests with norms for age and sex (Body page, Biological age page), one file per test.
const fitnessModules: Record<string, unknown> = fitnessModulesFiles;
export const FITNESS: readonly FitnessTestDef[] = Object.entries(fitnessModules).flatMap(([path, json]) => {
  const errors = validateFitnessTest(json);
  if (errors.length) {
    console.error(`Invalid knowledge file ${path}:`, errors);
    return [];
  }
  return [json as FitnessTestDef];
});
export const FITNESS_MAP: ReadonlyMap<string, FitnessTestDef> = new Map(FITNESS.map((t) => [t.id, t]));

// Animal foods, fruit and plants compared (Meals page), one file per topic.
const comparisonModules: Record<string, unknown> = comparisonModulesFiles;

export const FOOD_COMPARISON: readonly ComparisonTopicFile[] = Object.entries(comparisonModules)
  .flatMap(([path, json]) => {
    const errors = validateComparisonTopic(json);
    if (errors.length) {
      console.error(`Invalid knowledge file ${path}:`, errors);
      return [];
    }
    return [json as ComparisonTopicFile];
  })
  .sort((a, b) => TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic));

/** A marker for habit watches: the knowledge base, plus the derived PhenoAge gap. */
export const watchDef = (id: string): BiomarkerDef | undefined => BIOMARKER_MAP.get(id) ?? (id === PHENOAGE_GAP_ID ? PHENOAGE_GAP_DEF : undefined);
/** Watches compare with this map: every marker plus the PhenoAge gap. */
export const WATCH_DEFS: ReadonlyMap<string, BiomarkerDef> = new Map([...BIOMARKER_MAP, [PHENOAGE_GAP_ID, PHENOAGE_GAP_DEF]]);

// What has moved the aging clocks in studies (Biological age page), if the file is there and valid.
const clockModules = import.meta.glob<unknown>("../../../../knowledge/clocks/interventions.json", { eager: true, import: "default" });
export const CLOCK_FILE: ClockFile | undefined = Object.values(clockModules).flatMap((json) => {
  const errors = validateClockFile(json);
  if (errors.length > 0) console.error("Invalid knowledge file clocks/interventions.json:", errors);
  return errors.length === 0 ? [json as ClockFile] : [];
})[0];

/** What in the days before a test shifts some results (/knowledge/pretest/notes.json), validated. */
export const PRETEST: PretestKnowledge | undefined = (() => {
  const ok = validatePretest(pretestFile, new Set(BIOMARKER_MAP.keys())).length === 0;
  if (!ok && import.meta.env.DEV) console.warn("knowledge/pretest/notes.json is invalid");
  return ok ? (pretestFile as unknown as PretestKnowledge) : undefined;
})();
