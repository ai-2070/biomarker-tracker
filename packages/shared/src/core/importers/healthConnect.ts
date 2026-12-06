import { type BodyField, PLAUSIBLE } from "../body";
import { addDays } from "../dates";
import type { Measurement, SleepSession } from "../types";

/**
 * Health Connect readings (the Android app's plugin, apps/mobile/plugins/health-connect) turned into the
 * app's daily body values, with the same rules as the device-file import: one value per local day, sleep
 * dated by the morning woken up with naps added, steps and sleep as day totals, everything else the day's
 * average, impossible values dropped and counted, days with 0 steps left out (watch not worn).
 *
 * Health Connect adds up steps and average heart rate per day itself (`daily`, which removes overlaps
 * between a phone and a watch); every other type comes as raw records with their own time zone offset.
 *
 * Two values are worked out by the app because Samsung Health (and others) don't share them (the user's
 * choices, 2026-12-05), each labelled as such:
 * - Sleeping heart rate: the average heart rate during each night's sleep sessions (Health Connect averages
 *   each session; the night is the readings-weighted mean), never saved as resting heart rate.
 * - Active minutes, estimated: minutes in step intervals of 10 minutes or shorter at 100 steps a minute or
 *   faster (the consistent marker of moderate intensity in Tudor-Locke et al. 2018, PMID 29858465), plus
 *   logged workouts, counted once where they overlap.
 */

export interface HcDay {
  date: string;
  steps?: number;
  heartRate?: number;
  source?: string;
}
export interface HcPoint {
  source: string;
  /** Milliseconds since 1970 (UTC) and the reading's offset from UTC in seconds. */
  time: number;
  offset: number;
  value: number;
}
export interface HcPressure {
  source: string;
  time: number;
  offset: number;
  systolic: number;
  diastolic: number;
}
export interface HcGlucose extends HcPoint {
  /** Health Connect: 0 unknown, 1 general, 2 fasting, 3 before a meal, 4 after a meal. */
  relationToMeal: number;
}
export interface HcSleep {
  source: string;
  start: number;
  end: number;
  offset: number;
  /** Health Connect stages: 1 awake, 2 sleeping, 3 out of bed, 4 light, 5 deep, 6 REM, 7 awake in bed, 0 unknown. */
  stages: { start: number; end: number; stage: number }[];
}

export interface HcSteps {
  source: string;
  start: number;
  end: number;
  offset: number;
  count: number;
}
export interface HcExercise {
  source: string;
  start: number;
  end: number;
  offset: number;
  type: number;
}
/** Health Connect's average heart rate within one sleep session, and how many readings it came from. */
export interface HcSessionHeartRate {
  start: number;
  end: number;
  average?: number;
  count?: number;
}

export interface HcData {
  daily?: HcDay[];
  sleep?: HcSleep[];
  restingHeartRate?: HcPoint[];
  hrv?: HcPoint[];
  oxygen?: HcPoint[];
  weight?: HcPoint[];
  bodyFat?: HcPoint[];
  bloodPressure?: HcPressure[];
  glucose?: HcGlucose[];
  vo2max?: HcPoint[];
  /** Raw step intervals (for active minutes), usually only the last months. */
  steps?: HcSteps[];
  exercise?: HcExercise[];
  sleepHeartRate?: HcSessionHeartRate[];
}

export type HcReading = Omit<Measurement, "id" | "source">;

export interface HcResult {
  readings: HcReading[];
  /** Values outside what a body can show, by marker, left out. */
  dropped: Partial<Record<BodyField, number>>;
}

/** Health Connect's permission for each kind the app reads. */
export const HC_PERMISSIONS = {
  steps: "android.permission.health.READ_STEPS",
  heartRate: "android.permission.health.READ_HEART_RATE",
  restingHeartRate: "android.permission.health.READ_RESTING_HEART_RATE",
  hrv: "android.permission.health.READ_HEART_RATE_VARIABILITY",
  oxygen: "android.permission.health.READ_OXYGEN_SATURATION",
  weight: "android.permission.health.READ_WEIGHT",
  bodyFat: "android.permission.health.READ_BODY_FAT",
  bloodPressure: "android.permission.health.READ_BLOOD_PRESSURE",
  glucose: "android.permission.health.READ_BLOOD_GLUCOSE",
  vo2max: "android.permission.health.READ_VO2_MAX",
  sleep: "android.permission.health.READ_SLEEP",
  exercise: "android.permission.health.READ_EXERCISE",
  history: "android.permission.health.READ_HEALTH_DATA_HISTORY",
} as const;

const UNIT: Partial<Record<BodyField, string>> = {
  steps: "steps",
  heart_rate: "bpm",
  resting_hr: "bpm",
  hrv: "ms",
  spo2: "%",
  weight: "kg",
  body_fat: "%",
  bp_systolic: "mmHg",
  bp_diastolic: "mmHg",
  glucose_home: "mmol/L",
  vo2max: "mL/kg/min",
  sleep_duration: "h",
  sleep_deep: "h",
  sleep_rem: "h",
  sleeping_hr: "bpm",
  active_minutes: "min",
};

/** Package names of apps that write to Health Connect, for the saved note. */
const APP_NAMES: Record<string, string> = {
  "com.sec.android.app.shealth": "Samsung Health",
  "com.google.android.apps.fitness": "Google Fit",
  "com.fitbit.FitbitMobile": "Fitbit",
  "com.garmin.android.apps.connectmobile": "Garmin Connect",
  "com.ouraring.oura": "Oura",
  "com.withings.wiscale2": "Withings",
  "com.whoop.android": "Whoop",
  "com.polar.polarflow": "Polar Flow",
  "com.huami.watch.hmwatchmanager": "Zepp",
  "com.xiaomi.wearable": "Mi Fitness",
};
export const appName = (pkg: string | undefined) => (pkg ? (APP_NAMES[pkg] ?? pkg) : undefined);

/** The local calendar date of an instant, given its offset from UTC. */
export function localDate(ms: number, offsetSeconds: number): string {
  return new Date(ms + offsetSeconds * 1000).toISOString().slice(0, 10);
}
const localClock = (ms: number, offsetSeconds: number) => new Date(ms + offsetSeconds * 1000).toISOString().slice(0, 19);

const ASLEEP = new Set([2, 4, 5, 6]);
/** Tudor-Locke et al. 2018: 100 steps a minute or faster is moderate intensity. */
export const MODERATE_CADENCE = 100;
/** Longer step intervals average brisk and slow walking together, so they can't be judged by cadence. */
export const MAX_CADENCE_INTERVAL_MIN = 10;
/** A night's sleeping heart rate needs at least this many readings. */
const MIN_SLEEP_HR_READINGS = 10;
const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

export function healthConnectReadings(d: HcData): HcResult {
  const readings: HcReading[] = [];
  const dropped: Partial<Record<BodyField, number>> = {};
  const push = (field: BodyField, date: string, raw: number, sources: Iterable<string | undefined>, extra: Partial<HcReading> = {}) => {
    const p = PLAUSIBLE[field];
    if (!Number.isFinite(raw) || raw < p.min || raw > p.max) {
      dropped[field] = (dropped[field] ?? 0) + 1;
      return;
    }
    const value = field === "steps" ? Math.round(raw) : field.startsWith("sleep_") ? round(raw, 4) : round(raw, 2);
    const apps = [...new Set([...sources].map(appName).filter((x): x is string => !!x))];
    readings.push({
      biomarkerId: field,
      date,
      value,
      originalValue: value,
      originalUnit: UNIT[field]!,
      note: `From Health Connect${apps.length ? ` (${apps.join(", ")})` : ""}${field === "steps" || field.startsWith("sleep_") ? ", day total" : ", day average"}.`,
      ...extra,
    });
  };

  for (const day of d.daily ?? []) {
    if (day.steps !== undefined && day.steps > 0) push("steps", day.date, day.steps, [day.source]);
    if (day.heartRate !== undefined) push("heart_rate", day.date, day.heartRate, [day.source]);
  }

  const average = (field: BodyField, points: readonly HcPoint[] | undefined) => {
    const days = new Map<string, { sum: number; n: number; sources: Set<string> }>();
    for (const p of points ?? []) {
      const date = localDate(p.time, p.offset);
      const day = days.get(date) ?? { sum: 0, n: 0, sources: new Set<string>() };
      day.sum += p.value;
      day.n++;
      day.sources.add(p.source);
      days.set(date, day);
    }
    for (const [date, day] of days) push(field, date, day.sum / day.n, day.sources);
  };
  average("resting_hr", d.restingHeartRate);
  average("hrv", d.hrv);
  average("spo2", d.oxygen);
  average("weight", d.weight);
  average("body_fat", d.bodyFat);
  average("vo2max", d.vo2max);
  average(
    "bp_systolic",
    d.bloodPressure?.map((x) => ({ ...x, value: x.systolic })),
  );
  average(
    "bp_diastolic",
    d.bloodPressure?.map((x) => ({ ...x, value: x.diastolic })),
  );

  // Home glucose: fasting readings on their own when the day has them (the fasting range applies);
  // otherwise after-meal readings, marked so; a day of only general or unknown readings stays unmarked.
  const glucose = new Map<string, HcGlucose[]>();
  for (const g of d.glucose ?? []) {
    const date = localDate(g.time, g.offset);
    glucose.set(date, [...(glucose.get(date) ?? []), g]);
  }
  for (const [date, gs] of glucose) {
    const fasting = gs.filter((g) => g.relationToMeal === 2);
    const after = gs.filter((g) => g.relationToMeal === 4);
    const pick = fasting.length ? fasting : after.length ? after : gs;
    const mean = pick.reduce((s, g) => s + g.value, 0) / pick.length;
    push("glucose_home", date, mean, new Set(pick.map((g) => g.source)), fasting.length ? { fasted: true } : after.length ? { fasted: false } : {});
  }

  // Sleep: each session counts on the date it ended (the morning woken up); a day's sessions add up.
  const nights = new Map<string, { total: number; deep: number; rem: number; staged: boolean; sessions: SleepSession[]; sources: Set<string> }>();
  for (const s of d.sleep ?? []) {
    if (!(s.end > s.start)) continue;
    const date = localDate(s.end, s.offset);
    const n = nights.get(date) ?? { total: 0, deep: 0, rem: 0, staged: false, sessions: [], sources: new Set<string>() };
    const hours = (a: number, b: number) => (b - a) / 3_600_000;
    if (s.stages.length) {
      n.staged = true;
      for (const st of s.stages) {
        const h = hours(st.start, st.end);
        if (!(h > 0)) continue;
        if (ASLEEP.has(st.stage)) n.total += h;
        if (st.stage === 5) n.deep += h;
        if (st.stage === 6) n.rem += h;
      }
    } else {
      n.total += hours(s.start, s.end);
    }
    const offsetMinutes = Math.round(s.offset / 60);
    n.sessions.push({
      start: localClock(s.start, s.offset),
      end: localClock(s.end, s.offset),
      startOffsetMinutes: offsetMinutes,
      endOffsetMinutes: offsetMinutes,
      kind: "session",
      ...(appName(s.source) ? { source: appName(s.source)! } : {}),
    });
    n.sources.add(s.source);
    nights.set(date, n);
  }
  for (const [date, n] of nights) {
    if (n.total > 0) push("sleep_duration", date, n.total, n.sources, n.sessions.length <= 64 ? { sleepSessions: n.sessions } : {});
    if (n.staged && n.deep > 0) push("sleep_deep", date, n.deep, n.sources);
    if (n.staged && n.rem > 0) push("sleep_rem", date, n.rem, n.sources);
  }

  // Sleeping heart rate: each session's average, weighed by its number of readings, on the morning woken up.
  const sleepHr = new Map<string, { sum: number; n: number }>();
  const offsetOf = new Map((d.sleep ?? []).map((s) => [`${s.start}|${s.end}`, s.offset]));
  for (const h of d.sleepHeartRate ?? []) {
    const offset = offsetOf.get(`${h.start}|${h.end}`);
    if (offset === undefined || h.average === undefined || !h.count) continue;
    const date = localDate(h.end, offset);
    const night = sleepHr.get(date) ?? { sum: 0, n: 0 };
    night.sum += h.average * h.count;
    night.n += h.count;
    sleepHr.set(date, night);
  }
  for (const [date, night] of sleepHr)
    if (night.n >= MIN_SLEEP_HR_READINGS)
      push("sleeping_hr", date, night.sum / night.n, [], {
        note: `Worked out by the app from Health Connect: average heart rate during the night's sleep (${night.n} readings).`,
      });

  // Active minutes: each minute counted once, from brisk step intervals and workouts alike.
  const minutes = new Map<string, Set<number>>();
  const judged = new Set<string>();
  const mark = (start: number, end: number, offset: number) => {
    for (let m = Math.floor(start / 60_000); m < Math.ceil(end / 60_000); m++) {
      const date = localDate(m * 60_000, offset);
      const set = minutes.get(date) ?? new Set<number>();
      set.add(m);
      minutes.set(date, set);
    }
  };
  for (const st of d.steps ?? []) {
    const mins = (st.end - st.start) / 60_000;
    if (!(mins > 0) || mins > MAX_CADENCE_INTERVAL_MIN) continue;
    judged.add(localDate(st.start, st.offset));
    if (st.count / mins >= MODERATE_CADENCE) mark(st.start, st.end, st.offset);
  }
  for (const e of d.exercise ?? []) {
    if (!(e.end > e.start)) continue;
    judged.add(localDate(e.start, e.offset));
    mark(e.start, e.end, e.offset);
  }
  for (const date of judged)
    push("active_minutes", date, minutes.get(date)?.size ?? 0, [], {
      note: `Estimated by the app from Health Connect: minutes walking at ${MODERATE_CADENCE} steps a minute or faster, plus logged workouts.`,
    });

  readings.sort((a, b) => a.date.localeCompare(b.date) || a.biomarkerId.localeCompare(b.biomarkerId));
  return { readings, dropped };
}

/**
 * Where the next Health Connect read starts: 3 days before the last read (late readings still arrive), or
 * the whole history (ten years back; Health Connect gives what it has) the first time, when the app has
 * learned to read or work out more since (`version` below `current`), when another type was allowed
 * since, or when asked to read everything again.
 */
export function readStart(
  last: { date: string; version: number; permissions: readonly string[] } | undefined,
  granted: ReadonlySet<string>,
  current: number,
  today: string,
  everything = false,
): string {
  const full = everything || !last || last.version < current || [...granted].some((p) => !last.permissions.includes(p));
  return full ? addDays(today, -3650) : addDays(last.date, -3);
}
