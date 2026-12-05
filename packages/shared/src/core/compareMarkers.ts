/**
 * "Compare with…" on a marker chart: a second marker drawn under the first on the same dates (the
 * user's request, 2026-12-05: one part of the body changes another). Only drawn side by side: the app
 * never computes a correlation, because with ~100 markers about 1 in 20 pairs would look linked by
 * chance, and two lines moving together don't show that one causes the other.
 */

/**
 * Body and device measurements often looked at with blood results or with each other. A suggestion to
 * look, not a claim that they are linked; read in both directions.
 */
export const COMPARE_PAIRS: readonly (readonly [string, readonly string[]])[] = [
  ["weight", ["triglycerides", "hba1c", "glucose", "alt", "hdl", "bp_systolic"]],
  ["waist", ["triglycerides", "hba1c", "glucose", "alt", "hdl", "bp_systolic"]],
  ["body_fat", ["triglycerides", "hba1c", "hdl"]],
  ["sleep_duration", ["glucose_home", "resting_hr", "hrv_resting", "weight"]],
  ["steps", ["resting_hr", "hrv_resting", "weight", "hba1c"]],
  ["active_minutes", ["resting_hr", "hrv_resting", "weight", "hdl"]],
  ["vo2max", ["resting_hr", "hrv_resting"]],
  ["glucose_home", ["steps", "hba1c"]],
];

/** Markers suggested to compare with `id`, those with results only: the pairs above first, then the markers read with it. */
export function compareSuggestions(id: string, groups: readonly { markers: readonly string[] }[], available: ReadonlySet<string>, max = 4): string[] {
  const out: string[] = [];
  const add = (m: string) => {
    if (m !== id && available.has(m) && !out.includes(m)) out.push(m);
  };
  for (const [a, bs] of COMPARE_PAIRS) {
    if (a === id) bs.forEach(add);
    else if (bs.includes(id)) add(a);
  }
  for (const g of groups) if (g.markers.includes(id)) g.markers.forEach(add);
  return out.slice(0, max);
}

/** The dates both charts cover, so they share one time axis. */
export function sharedExtent(...dates: readonly (readonly { date: string }[])[]): { first: string; last: string } | undefined {
  let first = "";
  let last = "";
  for (const list of dates)
    for (const { date } of list) {
      if (!first || date < first) first = date;
      if (!last || date > last) last = date;
    }
  return first ? { first, last } : undefined;
}
