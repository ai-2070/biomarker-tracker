import { CALC_IDS } from "./markerCalcs";
import { citationErrors, PRESCRIBING } from "./nutrients";
import type { Citation } from "./types";

/**
 * Markers that are read together (/knowledge/groups/*.json): iron with CRP, thyroid hormones, kidney
 * markers and so on. One part of the body changes another, so a result means more next to the
 * results it moves with. A group explains how its parts work together and which patterns doctors
 * read across them, each pattern with sources. The app never matches a person's results to a
 * pattern (that would be a diagnosis): it shows the patterns as general knowledge and the person's
 * own results from the same blood test beside them.
 *
 * Some groups have a calculation medicine already uses (eGFR from creatinine and cystatin C, free
 * testosterone from total testosterone, SHBG and albumin, HOMA-IR, non-HDL cholesterol); those are
 * computed in `markerCalcs.ts` (tested), never by a model.
 */

/** One step of how the parts work together, drawn as a numbered flow. */
export interface GroupStep {
  label: string;
  text: string;
}

/** A pattern doctors read across two or more of the group's results, as general knowledge. */
export interface GroupPattern {
  /** Marker ids from the group that the pattern is about. */
  markers: string[];
  /** The pattern in a few words: "Ferritin normal, CRP high". */
  pattern: string;
  /** What the pattern is known to mean, in plain words, never about this person. */
  meaning: string;
  sources: Citation[];
}

/** A test doctors read with these that the app doesn't track (PTH with calcium). */
export interface GroupOtherTest {
  name: string;
  why: string;
}

export interface MarkerGroupDef {
  id: string;
  /** "Iron and its stores". */
  name: string;
  /** Short label for lists and links, 3–34 characters. */
  label: string;
  /** Marker ids, in the order they are shown (blood or body markers). */
  markers: string[];
  /** Two or three sentences: what the group is about. */
  summary: string;
  howTheyWork: GroupStep[];
  patterns: GroupPattern[];
  /** Calculations from `CALC_IDS` shown with the group. */
  calculations: string[];
  otherTests?: GroupOtherTest[];
  /** What reading these together can't tell. */
  cautions: string[];
  sources: Citation[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const len = (v: unknown, min: number, max: number): boolean => isStr(v) && v.length >= min && v.length <= max;

/** Wording that would turn general knowledge into a statement about the reader. */
export const DIAGNOSING =
  /\byou (?:have|may have|probably have|likely have|are (?:deficient|anaemic|anemic|diabetic))\b|\byour (?:thyroid|kidneys?|liver|heart) (?:is|are)\b/i;

/** Every piece of text in a group, for the wording checks. */
export function groupText(g: MarkerGroupDef): string[] {
  return [
    g.name,
    g.label,
    g.summary,
    ...g.howTheyWork.flatMap((s) => [s.label, s.text]),
    ...g.patterns.flatMap((p) => [p.pattern, p.meaning]),
    ...(g.otherTests ?? []).flatMap((o) => [o.name, o.why]),
    ...g.cautions,
  ];
}

/** Problems with a group file; empty means valid. `markerIds` = the knowledge base's marker ids. */
export function validateMarkerGroup(v: unknown, markerIds?: ReadonlySet<string>): string[] {
  if (!isObj(v)) return ["entry is not an object"];
  const errs: string[] = [];
  if (!isStr(v.id) || !/^[a-z0-9_]+$/.test(v.id)) errs.push("id must be lowercase_with_underscores");
  if (!len(v.name, 3, 60)) errs.push("name must be 3-60 characters");
  if (!len(v.label, 3, 34)) errs.push("label must be 3-34 characters");
  if (!len(v.summary, 60, 500)) errs.push("summary must be 60-500 characters");
  const markers = Array.isArray(v.markers) && v.markers.every(isStr) ? (v.markers as string[]) : undefined;
  if (!markers || markers.length < 2 || markers.length > 10) errs.push("markers must list 2-10 marker ids");
  else {
    if (new Set(markers).size !== markers.length) errs.push("a marker is listed twice");
    if (markerIds) for (const m of markers) if (!markerIds.has(m)) errs.push(`unknown marker ${m}`);
  }
  if (!Array.isArray(v.howTheyWork) || v.howTheyWork.length < 2 || v.howTheyWork.length > 6) errs.push("howTheyWork must have 2-6 steps");
  else
    v.howTheyWork.forEach((s, i) => {
      if (!isObj(s) || !len(s.label, 2, 40) || !len(s.text, 20, 300)) errs.push(`step ${i + 1} needs a label (2-40) and text (20-300)`);
    });
  if (!Array.isArray(v.patterns) || v.patterns.length < 2 || v.patterns.length > 8) errs.push("patterns must have 2-8 entries");
  else
    v.patterns.forEach((p, i) => {
      const at = `pattern ${i + 1}`;
      if (!isObj(p)) return errs.push(`${at} is not an object`);
      if (!Array.isArray(p.markers) || p.markers.length < 1 || !p.markers.every(isStr)) errs.push(`${at} needs marker ids`);
      else if (markers) for (const m of p.markers as string[]) if (!markers.includes(m)) errs.push(`${at} names ${m}, which isn't in the group`);
      if (!len(p.pattern, 8, 140)) errs.push(`${at} pattern must be 8-140 characters`);
      if (!len(p.meaning, 40, 450)) errs.push(`${at} meaning must be 40-450 characters`);
      errs.push(...citationErrors(p.sources, at));
    });
  if (!Array.isArray(v.calculations) || !v.calculations.every((c) => isStr(c) && (CALC_IDS as readonly string[]).includes(c)))
    errs.push("calculations must list known calculation ids (can be empty)");
  if (v.otherTests !== undefined) {
    if (!Array.isArray(v.otherTests)) errs.push("otherTests must be a list");
    else
      v.otherTests.forEach((o, i) => {
        if (!isObj(o) || !len(o.name, 2, 60) || !len(o.why, 20, 300)) errs.push(`other test ${i + 1} needs a name and why (20-300)`);
      });
  }
  if (!Array.isArray(v.cautions) || v.cautions.length < 1 || !v.cautions.every((c) => len(c, 20, 400)))
    errs.push("cautions must have 1+ entries of 20-400 characters");
  errs.push(...citationErrors(v.sources, "group"));
  if (errs.length === 0) {
    for (const t of groupText(v as unknown as MarkerGroupDef)) {
      if (PRESCRIBING.test(t)) errs.push(`prescribing wording: ${t}`);
      if (DIAGNOSING.test(t)) errs.push(`diagnosing wording: ${t}`);
      if (/—/.test(t)) errs.push(`em dash: ${t}`);
    }
  }
  return errs;
}

/** Groups that contain a marker, in the given order. */
export function groupsWith(groups: readonly MarkerGroupDef[], markerId: string): MarkerGroupDef[] {
  return groups.filter((g) => g.markers.includes(markerId));
}
