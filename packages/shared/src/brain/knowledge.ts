// The knowledge base Brain's tools read. Where the files come from is the host's business: the local server
// reads them from disk (apps/server/knowledge.ts), the Android app from the page's bundled modules
// (apps/web/src/app/phoneBrain). Either way they are validated here the same way, and invalid files are left out.
import { validateEvidenceClaim } from "../core/evidence";
import { type FitnessTestDef, validateFitnessTest } from "../core/fitnessTests";
import { validateBiomarkerDef } from "../core/knowledge";
import { type LifestyleDef, validateLifestyleDef } from "../core/lifestyle";
import { type LifeTableFile, validateLifeTables } from "../core/lifeTable";
import { type MarkerGroupDef, validateMarkerGroup } from "../core/markerGroups";
import type { FoodDb } from "../core/meals";
import { type MortalityModelFile, validateMortalityModels } from "../core/mortalityModel";
import { type NutrientDef, validateNutrientDef } from "../core/nutrients";
import { type PretestKnowledge, validatePretest } from "../core/pretest";
import type { BiomarkerDef, EvidenceClaim, FoodTable } from "../core/types";
import { validateWholeFoodDef, type WholeFoodDef, wholeFoodFor } from "../core/wholeFoods";

/** Reads the repository's knowledge folder. Paths are relative to it ("biomarkers", "foods/cofid-foods.json"). */
export interface KnowledgeSource {
  /** Every JSON file in a folder, parsed; an empty list when the folder doesn't exist. */
  folder(name: string): unknown[];
  /** One JSON file, parsed; undefined when it doesn't exist. */
  file(path: string): unknown;
}

let source: KnowledgeSource | undefined;

/** Sets where the knowledge comes from (once, when the host starts) and forgets anything read before. */
export function setKnowledgeSource(s: KnowledgeSource): void {
  source = s;
  cache = undefined;
  tables = undefined;
  mortality = undefined;
  foodDb = undefined;
}

function from(): KnowledgeSource {
  if (!source) throw new Error("Brain's knowledge base isn't loaded.");
  return source;
}

let tables: LifeTableFile | null | undefined;
/** Official country life tables, read once; invalid or missing files fail closed. */
export function lifeTables(): LifeTableFile | undefined {
  if (tables === undefined) {
    try {
      const value = from().file("lifetables/countries.json");
      tables = value !== undefined && validateLifeTables(value).length === 0 ? (value as LifeTableFile) : null;
    } catch {
      tables = null;
    }
  }
  return tables ?? undefined;
}

let mortality: MortalityModelFile | null | undefined;
/** Offline-fitted public-cohort coefficients. Invalid/missing files never become guessed parameters. */
export function mortalityModels(): MortalityModelFile | undefined {
  if (mortality === undefined) {
    try {
      const value = from().file("models/mortality.json");
      mortality = value !== undefined && validateMortalityModels(value).length === 0 ? (value as MortalityModelFile) : null;
    } catch {
      mortality = null;
    }
  }
  return mortality ?? undefined;
}

let cache:
  | {
      defs: Map<string, BiomarkerDef>;
      evidence: EvidenceClaim[];
      foods: FoodTable;
      nutrients: NutrientDef[];
      fitness: FitnessTestDef[];
      lifestyle: LifestyleDef[];
      wholeFoods: WholeFoodDef[];
      groups: MarkerGroupDef[];
      pretest: PretestKnowledge | undefined;
    }
  | undefined;

export function knowledge() {
  if (!cache) {
    const k = from();
    const defs = new Map<string, BiomarkerDef>();
    for (const j of k.folder("biomarkers")) if (validateBiomarkerDef(j).length === 0) defs.set((j as BiomarkerDef).id, j as BiomarkerDef);
    const evidence = k.folder("evidence").filter((j) => validateEvidenceClaim(j).length === 0) as EvidenceClaim[];
    const foods = k.file("foods/cofid-foods.json") as FoodTable;
    const nutrients = k.folder("nutrients").filter((j) => validateNutrientDef(j).length === 0) as NutrientDef[];
    const fitness = k.folder("fitness").filter((j) => validateFitnessTest(j).length === 0) as FitnessTestDef[];
    const lifestyle = k.folder("lifestyle").filter((j) => validateLifestyleDef(j).length === 0) as LifestyleDef[];
    const wholeFoods = k.folder("wholefoods").filter((j) => validateWholeFoodDef(j).length === 0) as WholeFoodDef[];
    const ids = new Set(defs.keys());
    const groups = k.folder("groups").filter((j) => validateMarkerGroup(j, ids).length === 0) as MarkerGroupDef[];
    const pj = k.file("pretest/notes.json");
    const pretest = pj !== undefined && validatePretest(pj, ids).length === 0 ? (pj as PretestKnowledge) : undefined;
    cache = { defs, evidence, foods, nutrients, fitness, lifestyle, wholeFoods, groups, pretest };
  }
  return cache;
}

let foodDb: FoodDb | undefined;
/** The full food table (every CoFID 2021 food), read on first use. */
export function foods(): FoodDb {
  foodDb ??= from().file("foods/cofid-all.json") as FoodDb;
  return foodDb;
}

/** Find a vitamin or mineral by id, name or other name (case-insensitive; "vitamin d", "cobalamin"). */
export function findNutrient(query: string): NutrientDef | undefined {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const words = query.trim().toLowerCase();
  // An exact id or name wins over another entry's other name ("potassium" is potassium, not iodine's "potassium iodide").
  const all = knowledge().nutrients;
  return all.find((n) => n.id === q || n.name.toLowerCase() === words) ?? all.find((n) => n.otherNames.some((o) => o.toLowerCase().startsWith(words)));
}

/** Find a lifestyle topic by id, name or other name ("sauna", "daily steps", "cold shower"). */
export function findLifestyle(query: string): LifestyleDef | undefined {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const words = query.trim().toLowerCase();
  return knowledge().lifestyle.find(
    (l) =>
      l.id === q || l.name.toLowerCase() === words || l.name.toLowerCase().startsWith(words) || l.otherNames.some((o) => o.toLowerCase().startsWith(words)),
  );
}

/** Find a whole food by id, name or other name ("evoo", "olive oil", "pomegranate juice"). */
export function findWholeFood(query: string): WholeFoodDef | undefined {
  const all = knowledge().wholeFoods;
  return (
    all.find(
      (f) =>
        f.id ===
        query
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, "_"),
    ) ?? wholeFoodFor(query, all)
  );
}

/** Find a marker by id, name, abbreviation or any alias (case-insensitive). */
export function findMarker(query: string): BiomarkerDef | undefined {
  const q = query.trim().toLowerCase();
  const { defs } = knowledge();
  if (defs.has(q)) return defs.get(q);
  for (const d of defs.values()) {
    if ([d.name, d.abbreviation ?? "", ...d.aliases].some((a) => a.toLowerCase() === q)) return d;
  }
  return undefined;
}
