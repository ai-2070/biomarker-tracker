import { addDays, todayIso } from "@bt/shared/core/dates";
import {
  HC_PERMISSIONS,
  type HcData,
  type HcDay,
  type HcGlucose,
  type HcPoint,
  type HcPressure,
  type HcSessionHeartRate,
  type HcSleep,
  type HcSteps,
  readStart,
} from "@bt/shared/core/importers/healthConnect";
import { inAndroidApp } from "./platform";

/**
 * The Android app's Health Connect plugin (apps/mobile/plugins/health-connect), reached through Tauri's
 * IPC. Exists only inside the Android app: everywhere else `healthConnectAvailable()` is false and none of
 * this runs. Read only; the page turns readings into daily values with tested shared code.
 */

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
const invoke = (): Invoke | undefined => (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

/** True inside the Android app (Tauri on Android), where Health Connect can be asked. */
export const healthConnectAvailable = inAndroidApp;

const call = <T>(cmd: string, args?: Record<string, unknown>) => {
  const i = invoke();
  if (!i) return Promise.reject(new Error("Health Connect is only in the Android app."));
  return i<T>(`plugin:health-connect|${cmd}`, args);
};

export type HcStatus = "available" | "update-required" | "unavailable";
export const hcStatus = () => call<{ status: HcStatus; android: number }>("status");
export const hcGranted = async () => new Set((await call<{ permissions: string[] }>("granted")).permissions);
export const hcRequest = async (permissions: string[]) => new Set((await call<{ permissions: string[] }>("request_permissions", { permissions })).permissions);
export const hcOpenSettings = () => call<{ opened: string }>("open_settings");

/** Every permission the app asks for: read only, and the history before the 30 days Health Connect allows by default. */
export const ALL_PERMISSIONS: string[] = Object.values(HC_PERMISSIONS);

const RECORD_KINDS = ["sleep", "restingHeartRate", "hrv", "oxygen", "weight", "bodyFat", "bloodPressure", "glucose", "vo2max", "exercise"] as const;
/** Raw step intervals are many (often one a minute), so only this many days are read for active minutes. */
const STEP_DAYS = 120;

/** Reads everything allowed between two local dates (inclusive). Types without permission are skipped, not errors. */
export async function hcRead(from: string, to: string, onStep?: (what: string) => void): Promise<HcData> {
  const granted = await hcGranted();
  const out: HcData = {};
  if (granted.has(HC_PERMISSIONS.steps) || granted.has(HC_PERMISSIONS.heartRate)) {
    onStep?.("steps and heart rate");
    out.daily = (await call<{ days: HcDay[] }>("read_daily", { from, to })).days;
  }
  // A day either side, so readings near midnight in another time zone aren't missed; dates come from each reading.
  const start = Date.parse(`${addDays(from, -1)}T00:00:00Z`);
  const end = Date.parse(`${addDays(to, 2)}T00:00:00Z`);
  for (const kind of RECORD_KINDS) {
    if (!granted.has(HC_PERMISSIONS[kind])) continue;
    onStep?.(kind);
    const records = (await call<{ records: unknown[] }>("read_records", { kind, from: start, to: end })).records;
    (out as Record<string, unknown>)[kind] = records as (HcPoint | HcPressure | HcGlucose | HcSleep)[];
  }
  if (granted.has(HC_PERMISSIONS.steps)) {
    onStep?.("steps for active minutes");
    const stepsFrom = Math.max(start, Date.parse(`${addDays(to, -STEP_DAYS)}T00:00:00Z`));
    out.steps = (await call<{ records: HcSteps[] }>("read_records", { kind: "steps", from: stepsFrom, to: end })).records;
  }
  if (granted.has(HC_PERMISSIONS.heartRate) && out.sleep?.length) {
    onStep?.("heart rate during sleep");
    const sessions = out.sleep.map((x) => ({ start: x.start, end: x.end }));
    out.sleepHeartRate = [];
    for (let i = 0; i < sessions.length; i += 100)
      out.sleepHeartRate.push(...(await call<{ intervals: HcSessionHeartRate[] }>("heart_rate_during", { intervals: sessions.slice(i, i + 100) })).intervals);
  }
  return out;
}

/**
 * What the app reads and works out from Health Connect. Raise it whenever that changes (a new type, a new
 * value worked out such as sleeping heart rate), so the next read covers the whole history again instead
 * of only the last days (the user's report, 2026-12-05: new values only appeared from the last read on).
 */
export const READ_VERSION = 2;

interface LastRead {
  date: string;
  version: number;
  permissions: string[];
}
const key = (profileId: string) => `hc:lastRead:${profileId}`;

/** The last read into this profile: the day it reached, with what was read then. */
export function lastRead(profileId: string): LastRead | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key(profileId)) ?? "null") as LastRead | null;
    return v && typeof v.date === "string" && typeof v.version === "number" && Array.isArray(v.permissions) ? v : undefined;
  } catch {
    return undefined;
  }
}
export const setLastRead = (profileId: string, date: string, granted: ReadonlySet<string>) =>
  localStorage.setItem(key(profileId), JSON.stringify({ date, version: READ_VERSION, permissions: [...granted] } satisfies LastRead));

/** Where the next read starts (readStart in the shared code, tested). */
export const readFrom = (profileId: string, granted: ReadonlySet<string>, everything = false): string =>
  readStart(lastRead(profileId), granted, READ_VERSION, todayIso(), everything);
