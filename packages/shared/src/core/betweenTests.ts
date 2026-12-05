import { addDays } from "./dates";
import type { MarkerGroupDef } from "./markerGroups";
import { isActiveOn } from "./protocols";
import { flagMeasurement, isOutOfRange, sortByDate } from "./trends";
import type { BiomarkerDef, Measurement, Profile, ProtocolEntry } from "./types";

/**
 * What else changed between two blood tests (the user's request, 2026-12-05): habits started or stopped,
 * sleep, activity and body measurements before each test, a different lab, a different fasting state.
 * Shown as "these changed in the same period", never as a cause: a jump in a result can come from any
 * of them, from the lab, or from ordinary variation. Only the person's own saved data is used.
 */

/** Daily measurements averaged over the 30 days up to each test (at least 7 days on each side). */
export const AVERAGED = ["sleep_duration", "steps", "active_minutes", "resting_hr", "hrv_resting", "bp_systolic", "bp_diastolic"] as const;
/** Measurements taken now and then: the latest in the 30 days up to each test. */
export const LATEST = ["weight", "waist", "body_fat"] as const;
const WINDOW = 30;
const MIN_DAYS = 7;

export interface BodyChange {
  id: string;
  kind: "average" | "latest";
  before: number;
  after: number;
  /** Readings on each side (days for averages). */
  counts: [number, number];
}

export interface BetweenTests {
  from: string;
  to: string;
  started: ProtocolEntry[];
  stopped: ProtocolEntry[];
  body: BodyChange[];
  /** The lab names printed on each test, when both are known and differ. */
  labs?: [string, string];
  /** Markers measured on both tests whose fasting state was recorded differently. */
  fasting: { id: string; before: boolean | undefined; after: boolean | undefined }[];
}

/** The lab named most often among a test's results. */
function labOf(ms: readonly Measurement[]): string | undefined {
  const n = new Map<string, number>();
  for (const m of ms) if (m.lab?.trim()) n.set(m.lab.trim(), (n.get(m.lab.trim()) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function body(measurements: readonly Measurement[], from: string, to: string): BodyChange[] {
  const out: BodyChange[] = [];
  const window = (id: string, end: string) =>
    sortByDate(measurements.filter((m) => m.biomarkerId === id && !m.qualifier && m.date > addDays(end, -WINDOW) && m.date <= end));
  for (const id of AVERAGED) {
    const side = (end: string) => {
      const days = new Map<string, number>();
      for (const m of window(id, end)) days.set(m.date, m.value);
      return [...days.values()];
    };
    const [a, b] = [side(from), side(to)];
    if (a.length < MIN_DAYS || b.length < MIN_DAYS) continue;
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    out.push({ id, kind: "average", before: mean(a), after: mean(b), counts: [a.length, b.length] });
  }
  for (const id of LATEST) {
    const [a, b] = [window(id, from).at(-1), window(id, to).at(-1)];
    if (a && b) out.push({ id, kind: "latest", before: a.value, after: b.value, counts: [1, 1] });
  }
  return out;
}

export function betweenTests(input: {
  from: string;
  to: string;
  measurements: readonly Measurement[];
  protocols: readonly ProtocolEntry[];
  /** Blood markers only, for the lab and fasting checks. */
  isBlood: (biomarkerId: string) => boolean;
}): BetweenTests {
  const { from, to, measurements, protocols, isBlood } = input;
  const on = (d: string) => measurements.filter((m) => m.date === d && isBlood(m.biomarkerId) && m.source !== "calculated");
  const [a, b] = [on(from), on(to)];
  const [labA, labB] = [labOf(a), labOf(b)];
  const fasting = b.flatMap((m) => {
    const p = a.find((x) => x.biomarkerId === m.biomarkerId);
    return p && p.fasted !== m.fasted && (p.fasted !== undefined || m.fasted !== undefined) ? [{ id: m.biomarkerId, before: p.fasted, after: m.fasted }] : [];
  });
  return {
    from,
    to,
    started: protocols.filter((p) => p.start > from && p.start <= to).sort((x, y) => x.start.localeCompare(y.start)),
    stopped: protocols.filter((p) => p.end !== undefined && p.end >= from && p.end < to && !isActiveOn(p, to)).sort((x, y) => x.end!.localeCompare(y.end!)),
    body: body(measurements, from, to),
    ...(labA && labB && labA.toLowerCase() !== labB.toLowerCase() ? { labs: [labA, labB] as [string, string] } : {}),
    fasting,
  };
}

/**
 * "Test together next time": for each result outside its range on a test, the other blood markers of
 * its groups that this test didn't include, and the tests doctors add that the app doesn't track. So the
 * next test can answer the question (low ferritin with no CRP can't be read). Never advice to test.
 */
export interface TestTogether {
  /** The out-of-range markers this concerns. */
  markers: string[];
  group: { id: string; name: string };
  /** Blood markers of the group missing from this test. */
  missing: string[];
  /** Tests the group's doctors add that the app doesn't track (TIBC, PTH…). */
  otherTests: string[];
}

export function testTogether(input: {
  date: string;
  measurements: readonly Measurement[];
  groups: readonly MarkerGroupDef[];
  defs: ReadonlyMap<string, BiomarkerDef>;
  profile: Profile;
}): TestTogether[] {
  const { date, measurements, groups, defs, profile } = input;
  const onDate = measurements.filter((m) => m.date === date);
  const have = new Set(onDate.map((m) => m.biomarkerId));
  const out = onDate.flatMap((m) => {
    const def = defs.get(m.biomarkerId);
    return def && def.category !== "Body" && isOutOfRange(flagMeasurement(def, m, profile)) ? [m.biomarkerId] : [];
  });
  const result: TestTogether[] = [];
  for (const g of groups) {
    const flagged = g.markers.filter((id) => out.includes(id));
    if (flagged.length === 0) continue;
    const missing = g.markers.filter((id) => !have.has(id) && defs.has(id) && defs.get(id)!.category !== "Body");
    if (missing.length === 0) continue;
    result.push({ markers: flagged, group: { id: g.id, name: g.name }, missing, otherTests: (g.otherTests ?? []).map((o) => o.name) });
  }
  return result;
}
