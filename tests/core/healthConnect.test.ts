import { appName, healthConnectReadings, localDate, readStart } from "@bt/shared/core/importers/healthConnect";
import { validSleepSessions } from "@bt/shared/core/sleepSessions";
import { describe, expect, it } from "vitest";

const SAMSUNG = "com.sec.android.app.shealth";
// 2026-03-10 07:00 in Vienna (UTC+1): 06:00 UTC.
const at = (iso: string) => Date.parse(iso);
const CET = 3600;

describe("localDate", () => {
  it("uses the reading's own offset, not the computer's", () => {
    expect(localDate(at("2026-03-09T23:30:00Z"), CET)).toBe("2026-03-10");
    expect(localDate(at("2026-03-09T23:30:00Z"), -5 * 3600)).toBe("2026-03-09");
  });
});

describe("healthConnectReadings", () => {
  it("steps and heart rate from Health Connect's own daily totals; days with 0 steps are left out", () => {
    const { readings } = healthConnectReadings({
      daily: [
        { date: "2026-03-10", steps: 9876.4, heartRate: 71.26, source: SAMSUNG },
        { date: "2026-03-11", steps: 0 },
      ],
    });
    expect(readings).toEqual([
      expect.objectContaining({
        biomarkerId: "heart_rate",
        date: "2026-03-10",
        value: 71.26,
        originalUnit: "bpm",
        note: "From Health Connect (Samsung Health), day average.",
      }),
      expect.objectContaining({ biomarkerId: "steps", date: "2026-03-10", value: 9876, note: "From Health Connect (Samsung Health), day total." }),
    ]);
  });

  it("averages point readings per local day", () => {
    const { readings } = healthConnectReadings({
      restingHeartRate: [
        { source: SAMSUNG, time: at("2026-03-10T05:00:00Z"), offset: CET, value: 58 },
        { source: SAMSUNG, time: at("2026-03-10T20:00:00Z"), offset: CET, value: 62 },
        { source: SAMSUNG, time: at("2026-03-10T23:30:00Z"), offset: CET, value: 70 },
      ],
      bloodPressure: [{ source: "x", time: at("2026-03-10T08:00:00Z"), offset: CET, systolic: 121, diastolic: 79 }],
    });
    expect(readings.filter((r) => r.biomarkerId === "resting_hr").map((r) => [r.date, r.value])).toEqual([
      ["2026-03-10", 60],
      ["2026-03-11", 70],
    ]);
    expect(readings.find((r) => r.biomarkerId === "bp_systolic")!.value).toBe(121);
    expect(readings.find((r) => r.biomarkerId === "bp_diastolic")!.value).toBe(79);
  });

  it("sleep: only asleep stages count, dated by the morning woken up, naps added; deep and REM apart", () => {
    const night = {
      source: SAMSUNG,
      start: at("2026-03-09T22:00:00Z"),
      end: at("2026-03-10T06:00:00Z"),
      offset: CET,
      stages: [
        { start: at("2026-03-09T22:00:00Z"), end: at("2026-03-10T01:00:00Z"), stage: 4 },
        { start: at("2026-03-10T01:00:00Z"), end: at("2026-03-10T02:30:00Z"), stage: 5 },
        { start: at("2026-03-10T02:30:00Z"), end: at("2026-03-10T03:00:00Z"), stage: 1 },
        { start: at("2026-03-10T03:00:00Z"), end: at("2026-03-10T06:00:00Z"), stage: 6 },
      ],
    };
    const nap = { source: SAMSUNG, start: at("2026-03-10T13:00:00Z"), end: at("2026-03-10T13:30:00Z"), offset: CET, stages: [] };
    const { readings } = healthConnectReadings({ sleep: [night, nap] });
    const get = (id: string) => readings.find((r) => r.biomarkerId === id)!;
    expect(get("sleep_duration")).toMatchObject({ date: "2026-03-10", value: 8 });
    expect(get("sleep_deep").value).toBe(1.5);
    expect(get("sleep_rem").value).toBe(3);
    const sessions = get("sleep_duration").sleepSessions!;
    expect(sessions[0]).toEqual({
      start: "2026-03-09T23:00:00",
      end: "2026-03-10T07:00:00",
      startOffsetMinutes: 60,
      endOffsetMinutes: 60,
      kind: "session",
      source: "Samsung Health",
    });
    expect(validSleepSessions(sessions, "sleep_duration", "2026-03-10")).toBe(true);
  });

  it("glucose: fasting readings on their own and marked; after-meal days marked not fasting", () => {
    const g = (iso: string, value: number, relationToMeal: number) => ({ source: "x", time: at(iso), offset: CET, value, relationToMeal });
    const { readings } = healthConnectReadings({
      glucose: [g("2026-03-10T06:00:00Z", 5.0, 2), g("2026-03-10T12:00:00Z", 7.9, 4), g("2026-03-11T12:00:00Z", 7.0, 4), g("2026-03-12T12:00:00Z", 6.0, 0)],
    });
    expect(readings.map((r) => [r.date, r.value, r.fasted])).toEqual([
      ["2026-03-10", 5, true],
      ["2026-03-11", 7, false],
      ["2026-03-12", 6, undefined],
    ]);
  });

  it("drops impossible values and counts them", () => {
    const { readings, dropped } = healthConnectReadings({ oxygen: [{ source: "x", time: at("2026-03-10T06:00:00Z"), offset: 0, value: 140 }] });
    expect(readings).toEqual([]);
    expect(dropped).toEqual({ spo2: 1 });
  });

  it("names known apps and keeps unknown package names", () => {
    expect(appName(SAMSUNG)).toBe("Samsung Health");
    expect(appName("org.example.ring")).toBe("org.example.ring");
  });
});

describe("worked out by the app", () => {
  const night = { source: SAMSUNG, start: at("2026-03-09T22:00:00Z"), end: at("2026-03-10T06:00:00Z"), offset: CET, stages: [] };
  const nap = { source: SAMSUNG, start: at("2026-03-10T13:00:00Z"), end: at("2026-03-10T13:30:00Z"), offset: CET, stages: [] };

  it("sleeping heart rate: sessions weighed by their readings, on the morning woken up; too few readings give none", () => {
    const { readings } = healthConnectReadings({
      sleep: [night, nap],
      sleepHeartRate: [
        { start: night.start, end: night.end, average: 54, count: 48 },
        { start: nap.start, end: nap.end, average: 66, count: 2 },
      ],
    });
    const hr = readings.find((r) => r.biomarkerId === "sleeping_hr")!;
    expect(hr).toMatchObject({ date: "2026-03-10", value: 54.48, originalUnit: "bpm" });
    expect(hr.note).toMatch(/^Worked out by the app/);
    expect(readings.some((r) => r.biomarkerId === "resting_hr")).toBe(false);
    expect(
      healthConnectReadings({ sleep: [night], sleepHeartRate: [{ start: night.start, end: night.end, average: 50, count: 5 }] }).readings.some(
        (r) => r.biomarkerId === "sleeping_hr",
      ),
    ).toBe(false);
  });

  it("active minutes: brisk short step intervals plus workouts, each minute once; slow and long intervals don't count", () => {
    const step = (iso: string, mins: number, count: number) => ({ source: SAMSUNG, start: at(iso), end: at(iso) + mins * 60_000, offset: CET, count });
    const { readings } = healthConnectReadings({
      steps: [
        step("2026-03-10T08:00:00Z", 10, 1150), // 115 a minute: 10 minutes
        step("2026-03-10T08:10:00Z", 5, 300), // 60 a minute: not counted
        step("2026-03-10T09:00:00Z", 60, 7000), // too long to judge
        step("2026-03-10T17:00:00Z", 10, 1100), // inside the workout below: counted once
      ],
      exercise: [{ source: SAMSUNG, start: at("2026-03-10T17:00:00Z"), end: at("2026-03-10T17:30:00Z"), offset: CET, type: 56 }],
    });
    const a = readings.find((r) => r.biomarkerId === "active_minutes")!;
    expect(a).toMatchObject({ date: "2026-03-10", value: 40, originalUnit: "min" });
    expect(a.note).toMatch(/^Estimated by the app/);
  });

  it("a day with only long step intervals and no workout gets no estimate", () => {
    const { readings } = healthConnectReadings({
      steps: [{ source: SAMSUNG, start: at("2026-03-10T09:00:00Z"), end: at("2026-03-10T10:00:00Z"), offset: CET, count: 7000 }],
    });
    expect(readings.some((r) => r.biomarkerId === "active_minutes")).toBe(false);
  });
});

describe("readStart", () => {
  const P = new Set(["a", "b"]);
  const last = { date: "2026-12-05", version: 2, permissions: ["a", "b"] };
  it("continues from 3 days before the last read", () => {
    expect(readStart(last, P, 2, "2026-12-06")).toBe("2026-12-02");
  });
  it("reads the whole history the first time, after the app learned more, after a new permission, or when asked", () => {
    const tenYears = "2016-12-08";
    expect(readStart(undefined, P, 2, "2026-12-06")).toBe(tenYears);
    expect(readStart({ ...last, version: 1 }, P, 2, "2026-12-06")).toBe(tenYears);
    expect(readStart(last, new Set(["a", "b", "c"]), 2, "2026-12-06")).toBe(tenYears);
    expect(readStart(last, P, 2, "2026-12-06", true)).toBe(tenYears);
  });
});
