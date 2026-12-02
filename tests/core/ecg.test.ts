import { demoEcg } from "@bt/shared/core/demo";
import {
  decodeWave,
  type EcgDocument,
  type EcgRecording,
  ecgError,
  ecgPaper,
  ecgSeconds,
  ecgsError,
  ecgsForBrain,
  encodeWave,
  isEcgTime,
  MAX_ECGS,
  MAX_WAVE_CHARS,
  mergeRecordings,
  parseEcgsForBrain,
  sortEcgs,
} from "@bt/shared/core/ecg";
import { isAppleEcgPath, parseAppleEcg } from "@bt/shared/core/importers/appleEcg";
import { describe, expect, it } from "vitest";

/** A made-up file in Apple's layout. */
function file(opts: { labels?: string[]; rate?: string; unit?: string; date?: string; samples?: string[]; result?: string; symptoms?: string } = {}): string {
  const labels = opts.labels ?? [
    "Name",
    "Date of Birth",
    "Recorded Date",
    "Classification",
    "Symptoms",
    "Software Version",
    "Device",
    "Sample Rate",
    "Lead",
    "Unit",
  ];
  const values = [
    "Test Person",
    '"Jan 1, 1980"',
    opts.date ?? "2026-11-15 08:12:30 +0100",
    opts.result ?? "Sinus Rhythm",
    opts.symptoms ?? "",
    "2.0",
    '"Watch7,3"',
    opts.rate ?? "512 hertz",
    "Lead I",
    opts.unit ?? "µV",
  ];
  const head = labels.map((l, i) => `${l},${values[i]}`);
  head.splice(8, 0, "", "");
  const samples = opts.samples ?? Array.from({ length: 1024 }, (_, i) => (i % 2 ? "-36.241" : "153.787"));
  return [...head, "", ...samples, ""].join("\n");
}
const read = (csv: string): EcgRecording => {
  const r = parseAppleEcg(csv);
  if (!r.ok) throw new Error(r.error);
  return r.ecg;
};
const recording = (id: string, date: string, extra: Partial<EcgRecording> = {}): EcgRecording => ({
  ...read(file({ date: `${date} 08:00:00 +0000` })),
  id,
  ...extra,
});
const doc = (id: string, date: string, extra: Partial<EcgDocument> = {}): EcgDocument => ({ id, kind: "document", date, source: "City clinic", ...extra });

describe("Apple Watch ECG files", () => {
  it("reads the date, the watch's own words and the samples, and never the name or birth date", () => {
    const e = read(file({ symptoms: "Rapid heartbeat" }));
    expect(e).toMatchObject({
      kind: "recording",
      date: "2026-11-15",
      time: "08:12",
      recordedAt: "2026-11-15T08:12:30+01:00",
      source: "Apple Watch",
      result: "Sinus Rhythm",
      symptoms: "Rapid heartbeat",
      device: "Watch7,3",
      software: "2.0",
      lead: "Lead I",
      rate: 512,
      samples: 1024,
    });
    expect(decodeWave(e.wave)!.slice(0, 2)).toEqual([154, -36]);
    expect(JSON.stringify(e)).not.toMatch(/Test Person|1980/);
    expect(ecgError(e)).toBeUndefined();
  });

  it("reads decimal commas as decimals, not as two columns or thousands", () => {
    const samples = Array.from({ length: 600 }, (_, i) => (i === 0 ? "153,787" : i === 1 ? "-36,241" : i === 2 ? "1.234,5" : i === 3 ? "1,234.5" : "0,4"));
    expect(decodeWave(read(file({ samples })).wave)!.slice(0, 5)).toEqual([154, -36, 1235, 1235, 0]);
    expect(read(file({ rate: "512,000 hertz" })).rate).toBe(512);
    expect(read(file({ rate: "510,5 hertz" })).rate).toBe(510.5);
    expect(read(file({ rate: "512.000 hertz" })).rate).toBe(512);
  });

  it("takes translated labels by their order, and still drops the name", () => {
    const e = read(
      file({
        labels: ["Nimi", "Syntymäaika", "Tallennuspäivä", "Luokitus", "Oireet", "Ohjelmistoversio", "Laite", "Näytteenottotaajuus", "Kytkentä", "Yksikkö"],
        result: "Sinusrytmi",
      }),
    );
    expect(e).toMatchObject({ result: "Sinusrytmi", rate: 512, lead: "Lead I" });
    expect(JSON.stringify(e)).not.toContain("Test Person");
  });

  it("handles a byte order mark, Windows line ends, both micro signs, millivolts and 12-hour times", () => {
    expect(read(`﻿${file().replaceAll("\n", "\r\n")}`).samples).toBe(1024);
    expect(decodeWave(read(file({ unit: "μV" })).wave)![0]).toBe(154);
    expect(decodeWave(read(file({ unit: "mV", samples: Array(600).fill("0.5") })).wave)![0]).toBe(500);
    expect(read(file({ date: "2026-11-15 12:05:00 AM +0530" })).recordedAt).toBe("2026-11-15T00:05:00+05:30");
    expect(read(file({ date: "2026-11-15 1:05:00 pm -0400" })).time).toBe("13:05");
  });

  it("gives the same recording the same id whatever export it is in, and another moment another id", () => {
    expect(read(file()).id).toBe(read(file({ date: "2026-11-15 07:12:30 +0000" })).id);
    expect(read(file()).id).not.toBe(read(file({ date: "2026-11-15 08:12:31 +0100" })).id);
  });

  it("refuses what it can't read instead of guessing", () => {
    const why = (csv: string) => {
      const r = parseAppleEcg(csv);
      return r.ok ? "" : r.error;
    };
    expect(why(file({ date: "" }))).toMatch(/no recording date/);
    expect(why(file({ date: "2026-02-30 08:00:00 +0100" }))).toMatch(/no recording date/);
    expect(why(file({ date: "2026-11-15 08:12:30" }))).toMatch(/no recording date/);
    expect(why(file({ rate: "fast" }))).toMatch(/sample rate/);
    expect(why(file({ rate: "512000 hertz" }))).toMatch(/sample rate/);
    expect(why(file({ unit: "mmHg" }))).toMatch(/unit/);
    expect(why(file({ samples: [...Array(600).fill("1.0"), "oops"] }))).toMatch(/voltage/);
    expect(why(file({ samples: [...Array(600).fill("1.0"), "9999999"] }))).toMatch(/impossible/);
    expect(why(file({ samples: Array(100).fill("1.0") }))).toMatch(/less than a second/);
    expect(why("Date,Weight (kg)\n2026-03-01,80")).toMatch(/no recording date/);
    expect(why("")).not.toBe("");
  });

  it("finds ECG files in an export by their path", () => {
    expect(isAppleEcgPath("export.zip/apple_health_export/electrocardiograms/ecg_2026-11-15.csv")).toBe(true);
    expect(isAppleEcgPath("ecg_2026-11-15_1.csv")).toBe(true);
    expect(isAppleEcgPath("export.zip/apple_health_export/export.xml")).toBe(false);
    expect(isAppleEcgPath("ecg_notes.csv")).toBe(false);
    expect(isAppleEcgPath("electrocardiograms/readme.txt")).toBe(false);
  });
});

describe("samples as text", () => {
  it("gives back exactly the whole microvolts", () => {
    const v = [0, 1, -1, 63, -64, 64, 127, 128, -128, 40_000, -40_000, 0, 1792, -702];
    expect(decodeWave(encodeWave(v))).toEqual(v);
    expect(decodeWave(encodeWave([]))).toEqual([]);
    expect(decodeWave(encodeWave([1.6, -1.6]))).toEqual([2, -2]);
  });
  it("refuses damaged text", () => {
    expect(decodeWave("not base64 !")).toBeUndefined();
    // A number cut off in the middle.
    expect(decodeWave(btoa("\u0080"))).toBeUndefined();
    expect(decodeWave(btoa("\u0080\u0080\u0080\u0080\u0080\u0001"))).toBeUndefined();
  });
});

describe("checking entries", () => {
  it("accepts recordings and documents and refuses damaged ones", () => {
    const ok = recording("a", "2026-11-15");
    expect(
      ecgsError([ok, doc("d", "2026-11-16", { time: "09:30", result: "Normal sinus rhythm", note: "Line one\nline two", file: "x.pdf" })]),
    ).toBeUndefined();
    for (const bad of [
      { ...ok, samples: 10 },
      { ...ok, wave: "!" },
      { ...ok, rate: 0 },
      { ...ok, rate: Number.NaN },
      { ...ok, date: "2026-11-16" },
      { ...ok, source: " " },
      { ...ok, id: "../x" },
      { ...ok, kind: "other" },
      { ...ok, result: "x".repeat(201) },
      { ...doc("d", "2026-13-01") },
      { ...doc("d", "2026-11-16"), time: "24:00" },
      { ...doc("d", "2026-11-16"), note: "a\u0007b" },
      { ...doc("d", "2026-11-16"), file: 3 },
      null,
      [],
    ])
      expect(ecgError(bad)).toBeTruthy();
    expect(ecgsError("x")).toBeTruthy();
    expect(ecgsError([ok, ok])).toMatch(/duplicate/);
    expect(ecgsError(Array.from({ length: MAX_ECGS + 1 }, (_, i) => doc(`d${i}`, "2026-11-16")))).toMatch(/too many/);
    expect(isEcgTime("23:59")).toBe(true);
    expect(isEcgTime("9:30")).toBe(false);
  });

  it("sorts newest first", () => {
    const list = [doc("a", "2026-11-15"), doc("b", "2026-11-16", { time: "08:00" }), doc("c", "2026-11-16", { time: "20:00" }), doc("d", "2026-11-16")];
    expect(sortEcgs(list).map((e) => e.id)).toEqual(["c", "b", "d", "a"]);
  });
});

describe("importing again", () => {
  it("updates a recording already there, keeps the person's note, and adds only new ones", () => {
    const old = { ...recording("a", "2026-11-15"), note: "felt fine" };
    const r = mergeRecordings(
      [old, doc("d", "2026-11-01")],
      [recording("a", "2026-11-15", { result: "Inconclusive" }), recording("b", "2026-11-16"), recording("b", "2026-11-16")],
    );
    expect(r).toMatchObject({ added: 1, updated: 1, full: 0 });
    expect(r.put.find((e) => e.id === "a")).toMatchObject({ note: "felt fine", result: "Inconclusive" });
    expect(r.put).toHaveLength(2);
  });
  it("keeps the newest when a profile is full, and says how many don't fit", () => {
    const full = recording("big", "2020-01-01", { wave: "A".repeat(MAX_WAVE_CHARS - 5000) });
    const r = mergeRecordings([full], [recording("old", "2026-11-01"), recording("new", "2026-11-16")]);
    expect(r.put.map((e) => e.id)).toEqual(["new"]);
    expect(r).toMatchObject({ added: 1, full: 1 });
  });
});

describe("ECG paper", () => {
  it("lays the samples out at 25 mm a second and 10 mm a millivolt, unfiltered, with strips that meet", () => {
    const rate = 100;
    const v = Array.from({ length: 1000 }, (_, i) => (i === 50 ? 1000 : 0));
    const p = ecgPaper(v, rate, 5);
    expect(p).toMatchObject({ width: 125, height: 15, cut: false });
    expect(p.strips.map((s) => [s.from, s.to])).toEqual([
      [0, 5],
      [5, 10],
    ]);
    // Sample 50 is half a second in (12.5 mm) and 1 mV above the middle (10 mm higher than the rest).
    expect(p.strips[0]!.path).toContain("L12.50 0.00");
    expect(p.strips[0]!.path).toContain("M0.00 10.00");
    expect(p.strips[0]!.path.endsWith("L125.00 10.00")).toBe(true);
    expect(p.strips[1]!.path.endsWith("L124.75 10.00")).toBe(true);
  });
  it("centres on the median, grows with the trace up to 2 mV each way, and says when it is cut", () => {
    expect(ecgPaper([5000, 5000, 5000, 5800], 100, 5)).toMatchObject({ height: 15, cut: false });
    expect(ecgPaper([0, 0, 0, 1600, -900], 100, 5)).toMatchObject({ height: 30, cut: false });
    expect(ecgPaper([0, 0, 0, 9000, -9000], 100, 5)).toMatchObject({ height: 40, cut: true });
    expect(ecgPaper([], 100, 5).strips).toEqual([]);
  });
  it("says how long a recording is", () => {
    expect(ecgSeconds({ samples: 15360, rate: 512 })).toBe("30 seconds");
    expect(ecgSeconds({ samples: 14950, rate: 500 })).toBe("29.9 seconds");
  });
});

describe("what Brain may know", () => {
  it("is the date, the source and the quoted result: never a trace, file, device or note", () => {
    const list = ecgsForBrain([
      { ...recording("a", "2026-11-15"), note: "secret", symptoms: "Dizziness" },
      doc("d", "2026-11-16", { file: "private.pdf", note: "secret" }),
    ]);
    expect(list).toEqual([
      { date: "2026-11-16", source: "City clinic" },
      { date: "2026-11-15", source: "Apple Watch", result: "Sinus Rhythm", symptoms: "Dizziness" },
    ]);
    const sent = [{ ...recording("a", "2026-11-15"), note: "secret" }, { date: "nope", source: "x" }, 4];
    expect(parseEcgsForBrain(sent)).toEqual([{ date: "2026-11-15", source: "Apple Watch", result: "Sinus Rhythm" }]);
    expect(parseEcgsForBrain("x")).toEqual([]);
    expect(ecgsForBrain(Array.from({ length: 50 }, (_, i) => doc(`d${i}`, "2026-11-16")))).toHaveLength(20);
  });
});

describe("the example's ECG", () => {
  it("is sound, 30 seconds long, the same every time and marked as an example", () => {
    const e = demoEcg("2026-11-22");
    expect(ecgError(e)).toBeUndefined();
    expect(ecgSeconds(e)).toBe("30 seconds");
    expect(e.source).toMatch(/example/i);
    expect(demoEcg("2026-11-22")).toEqual(e);
    expect(ecgPaper(decodeWave(e.wave)!, e.rate, 10).cut).toBe(false);
  });
});
