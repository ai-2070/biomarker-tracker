import { CALC_IDS, CALCS } from "./markerCalcs";
import type { MarkerGroupDef } from "./markerGroups";
import type { NutrientDef } from "./nutrients";
import { PHENOAGE_MARKERS } from "./phenoage";
import { INTERFERENCES } from "./testSummary";
import type { EvidenceClaim } from "./types";

/**
 * Everything one marker is connected to in the app, in one place (the user's request, 2026-12-05: "one
 * part of the human body changes the other"): what can change it, what it is read with, and what it
 * feeds into. Every link comes from a sourced knowledge file or from the app's own formulas; nothing is
 * inferred from the person's data, and no link says that one thing caused another in this person.
 */

export type ChangedByKind = "evidence" | "food" | "lifestyle" | "test-skew" | "calculated-from";
export type FeedsIntoKind = "phenoage" | "heart-age" | "fitness-age" | "calculation";

export interface ChangedBy {
  kind: ChangedByKind;
  /** Claim, food, lifestyle, nutrient or marker id. */
  id: string;
  label: string;
  /** "Moderate evidence · when low", "Can make a result read wrong". */
  detail?: string;
}

export interface MarkerConnections {
  marker: string;
  /** Vitamins and minerals whose files list this marker among the tests used to check them (ferritin → iron, CRP → iron). */
  measures: { id: string; name: string }[];
  changedBy: ChangedBy[];
  readWith: { id: string; name: string; markers: string[] }[];
  feedsInto: { kind: FeedsIntoKind; id: string; label: string }[];
}

export interface ConnectionsKnowledge {
  evidence: readonly EvidenceClaim[];
  nutrients: readonly NutrientDef[];
  foods: readonly { id: string; name: string; markers: readonly string[] }[];
  lifestyle: readonly { id: string; name: string; markers: readonly string[] }[];
  groups: readonly MarkerGroupDef[];
}

const GRADE_WORD: Record<EvidenceClaim["grade"], string> = { high: "Strong", moderate: "Moderate", low: "Limited", "very low": "Very limited" };

export function markerConnections(markerId: string, kb: ConnectionsKnowledge): MarkerConnections {
  const measures = kb.nutrients.filter((n) => n.status.biomarkerIds.includes(markerId)).map((n) => ({ id: n.id, name: n.name }));

  const changedBy: ChangedBy[] = [];
  for (const c of kb.evidence) {
    const m = c.markers.find((x) => x.biomarkerId === markerId);
    if (m) changedBy.push({ kind: "evidence", id: c.id, label: c.lever, detail: `${GRADE_WORD[c.grade]} evidence · when ${m.helpsWhen}` });
  }
  for (const f of kb.foods) if (f.markers.includes(markerId)) changedBy.push({ kind: "food", id: f.id, label: f.name });
  for (const l of kb.lifestyle) if (l.markers.includes(markerId)) changedBy.push({ kind: "lifestyle", id: l.id, label: l.name });
  for (const rule of INTERFERENCES) {
    const n = kb.nutrients.find((x) => x.id === rule.nutrient);
    if (n && rule.markers.includes(markerId)) changedBy.push({ kind: "test-skew", id: n.id, label: n.name, detail: "Can make the result read wrong" });
  }
  const from = new Set<string>();
  for (const c of CALC_IDS) if (CALCS[c].flagged && CALCS[c].equals === markerId) for (const i of CALCS[c].inputs) from.add(i);
  for (const id of from) changedBy.push({ kind: "calculated-from", id, label: id, detail: "Worked out from it when the lab printed none" });

  const readWith = kb.groups
    .filter((g) => g.markers.includes(markerId))
    .map((g) => ({ id: g.id, name: g.name, markers: g.markers.filter((m) => m !== markerId) }));

  const feedsInto: MarkerConnections["feedsInto"] = [];
  if ((PHENOAGE_MARKERS as readonly string[]).includes(markerId)) feedsInto.push({ kind: "phenoage", id: "phenoage", label: "PhenoAge (biological age)" });
  if (markerId === "bp_systolic" || markerId === "weight") feedsInto.push({ kind: "heart-age", id: "heart_age", label: "Heart age" });
  if (markerId === "vo2max") feedsInto.push({ kind: "fitness-age", id: "fitness_age", label: "Fitness age" });
  for (const c of CALC_IDS) if (CALCS[c].inputs.includes(markerId)) feedsInto.push({ kind: "calculation", id: c, label: CALCS[c].name });

  return { marker: markerId, measures, changedBy, readWith, feedsInto };
}
