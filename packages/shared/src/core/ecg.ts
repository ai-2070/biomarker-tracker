// ECG recordings (electrocardiograms). The app keeps and shows what a watch recorded or what a clinic printed, and
// quotes the result the device or clinic gave. It never reads the trace: no heart rate, no intervals, no rhythm and
// no opinion are worked out from it, here or by Brain. Stored as `ecgs.json` in the profile folder.
import { isIsoDate } from "./dates";

interface EcgBase {
  id: string;
  /** The day it was recorded, on the recording device's own clock. */
  date: string;
  /** "HH:MM" on the same clock, when known. */
  time?: string;
  /** Where it is from: "Apple Watch", or what the person typed ("Galaxy Watch", "City clinic"). */
  source: string;
  /** The result as the device or clinic worded it, quoted and never interpreted. */
  result?: string;
  /** The person's own note. Never sent to Brain. */
  note?: string;
}

/** A recording with its samples, drawn by the app (Apple Health export). */
export interface EcgRecording extends EcgBase {
  kind: "recording";
  /** With the offset the watch wrote: "2025-01-15T00:05:27+01:00". */
  recordedAt: string;
  /** Symptoms the person noted on the watch, as written in the file. */
  symptoms?: string;
  /** The device's model as the file names it ("Watch6,14"), and its ECG software version. */
  device?: string;
  software?: string;
  lead?: string;
  /** Samples per second. */
  rate: number;
  samples: number;
  /** The samples in whole microvolts, `encodeWave`. */
  wave: string;
}

/** Any other ECG: a PDF or photo kept as it is, with what the person typed. */
export interface EcgDocument extends EcgBase {
  kind: "document";
  /** The file's name in the profile's `files` folder; missing when the file isn't kept (browser-only copy). */
  file?: string;
}

export type EcgEntry = EcgRecording | EcgDocument;

export const MAX_ECGS = 1000;
/** All waves together: a profile is saved as one request of at most 20 MB. */
export const MAX_WAVE_CHARS = 8_000_000;
/** Five minutes at 1000 samples a second; a watch recording is 30 seconds. */
export const MAX_SAMPLES = 300_000;
export const MIN_RATE = 50;
export const MAX_RATE = 2000;
/** Nothing a skin electrode records comes near this; a bigger number is a misread file. */
export const MAX_MICROVOLTS = 50_000;

// ---- The samples as text ---------------------------------------------------------------------------

/** Whole microvolts as base64: zigzag varints of the steps between samples (a byte or two a sample). */
export function encodeWave(microvolts: readonly number[]): string {
  const bytes: number[] = [];
  let last = 0;
  for (const value of microvolts) {
    const v = Math.round(value);
    const step = v - last;
    last = v;
    let n = step < 0 ? -step * 2 - 1 : step * 2;
    while (n > 127) {
      bytes.push((n % 128) + 128);
      n = Math.floor(n / 128);
    }
    bytes.push(n);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.slice(i, i + 8192));
  return btoa(out);
}

/** The samples in microvolts, or undefined when the text is damaged. */
export function decodeWave(wave: string): number[] | undefined {
  let bytes: string;
  try {
    bytes = atob(wave);
  } catch {
    return undefined;
  }
  const out: number[] = [];
  let last = 0;
  for (let i = 0; i < bytes.length; ) {
    let n = 0;
    let scale = 1;
    for (;;) {
      if (i >= bytes.length || scale > 2 ** 21) return undefined;
      const byte = bytes.charCodeAt(i++);
      n += (byte % 128) * scale;
      if (byte < 128) break;
      scale *= 128;
    }
    last += n % 2 ? -(n + 1) / 2 : n / 2;
    out.push(last);
  }
  return out;
}

// ---- Checking --------------------------------------------------------------------------------------

export const ECG_TEXT_LIMITS = { source: 80, result: 200, note: 2000, symptoms: 300, device: 60, software: 40, lead: 40, file: 300 } as const;
const LIMITS = ECG_TEXT_LIMITS;

/** Control characters other than tab and line breaks. */
const hasControl = (s: string) => [...s].some((c) => (c < " " && c !== "\n" && c !== "\t" && c !== "\r") || c === "\u007f");
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max && !hasControl(v);
const optional = (v: unknown, max: number) => v === undefined || text(v, max);

export const isEcgTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** A problem with one entry, or undefined when it is sound. */
export function ecgError(v: unknown): string | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return "An ECG entry is damaged.";
  const e = v as Record<string, unknown>;
  if (typeof e.id !== "string" || !/^[\w-]{1,80}$/.test(e.id)) return "An ECG entry has no valid id.";
  if (typeof e.date !== "string" || !isIsoDate(e.date)) return "An ECG entry has no valid date.";
  if (e.time !== undefined && !isEcgTime(e.time)) return "An ECG entry's time isn't valid.";
  if (!text(e.source, LIMITS.source)) return "Say where the ECG is from (up to 80 characters).";
  if (!optional(e.result, LIMITS.result)) return "The ECG's result is too long (up to 200 characters).";
  if (!optional(e.note, LIMITS.note)) return "The ECG's note is too long (up to 2,000 characters).";
  if (e.kind === "document") return optional(e.file, LIMITS.file) ? undefined : "An ECG entry's file name is damaged.";
  if (e.kind !== "recording") return "An ECG entry is damaged.";
  if (typeof e.recordedAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(e.recordedAt) || !e.recordedAt.startsWith(e.date))
    return "An ECG recording's date and time are damaged.";
  for (const key of ["symptoms", "device", "software", "lead"] as const) if (!optional(e[key], LIMITS[key])) return "An ECG recording's details are damaged.";
  if (typeof e.rate !== "number" || !(e.rate >= MIN_RATE && e.rate <= MAX_RATE)) return "An ECG recording's sample rate is damaged.";
  const damaged = "An ECG recording's samples are damaged.";
  if (!Number.isInteger(e.samples) || (e.samples as number) < 1 || (e.samples as number) > MAX_SAMPLES) return damaged;
  if (typeof e.wave !== "string" || e.wave.length > MAX_SAMPLES * 4) return damaged;
  const wave = decodeWave(e.wave);
  if (!wave || wave.length !== e.samples || wave.some((x) => Math.abs(x) > MAX_MICROVOLTS)) return damaged;
  return undefined;
}

/** Problems with a whole list; undefined means valid. */
export function ecgsError(v: unknown): string | undefined {
  if (!Array.isArray(v)) return "The ECG list is damaged.";
  if (v.length > MAX_ECGS) return "There are too many ECGs to keep in one profile.";
  const ids = new Set<string>();
  let wave = 0;
  for (const row of v) {
    const problem = ecgError(row);
    if (problem) return problem;
    const e = row as EcgEntry;
    if (ids.has(e.id)) return "The ECG list contains duplicate IDs.";
    ids.add(e.id);
    if (e.kind === "recording") wave += e.wave.length;
  }
  return wave > MAX_WAVE_CHARS ? "There are too many ECG recordings to keep in one profile." : undefined;
}

const stamp = (e: EcgEntry) => `${e.date}T${e.time ?? ""}`;
/** Newest first; a day's entries with a time before those without. */
export const sortEcgs = <T extends EcgEntry>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => (stamp(a) === stamp(b) ? a.id.localeCompare(b.id) : stamp(a) < stamp(b) ? 1 : -1));

/**
 * Recordings read again are recognised by their id (the moment they were recorded): the file's details win, the
 * person's note stays. New ones are added newest first while they fit in one profile; `full` counts those that don't.
 */
export function mergeRecordings(
  existing: readonly EcgEntry[],
  read: readonly EcgRecording[],
): { put: EcgRecording[]; added: number; updated: number; full: number } {
  const have = new Map(existing.map((e) => [e.id, e]));
  let count = existing.length;
  let wave = existing.reduce((n, e) => n + (e.kind === "recording" ? e.wave.length : 0), 0);
  const put: EcgRecording[] = [];
  let added = 0;
  let updated = 0;
  let full = 0;
  const seen = new Set<string>();
  for (const r of sortEcgs(read)) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const old = have.get(r.id);
    const grows = r.wave.length - (old?.kind === "recording" ? old.wave.length : 0);
    if (wave + grows > MAX_WAVE_CHARS || (!old && count >= MAX_ECGS)) {
      full++;
      continue;
    }
    wave += grows;
    if (old) updated++;
    else {
      added++;
      count++;
    }
    put.push(old?.note ? { ...r, note: old.note } : r);
  }
  return { put, added, updated, full };
}

// ---- Drawing on ECG paper --------------------------------------------------------------------------

/** Standard paper: 25 mm a second, 10 mm a millivolt. */
export const MM_PER_SECOND = 25;
export const MM_PER_MV = 10;
/** The tallest paper, in millivolts above and below the middle. */
const MOST_MV = 2;

export interface EcgStrip {
  /** Seconds from the start of the recording. */
  from: number;
  to: number;
  /** SVG path in millimetres. */
  path: string;
}

export interface EcgPaper {
  strips: EcgStrip[];
  /** Millimetres of every strip. */
  width: number;
  height: number;
  /** Whether some of the trace lies beyond the paper and is cut off. */
  cut: boolean;
}

/**
 * The trace laid out in strips. Only the paper is placed (its middle at the recording's median voltage); the samples
 * are drawn as they are, with no filter or smoothing.
 */
export function ecgPaper(microvolts: readonly number[], rate: number, secondsPerStrip: number): EcgPaper {
  const sorted = [...microvolts].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const above = (sorted.at(-1) ?? 0) - middle;
  const below = middle - (sorted[0] ?? 0);
  // Whole big squares (0.5 mV).
  const squares = (v: number, least: number) => Math.min(MOST_MV, Math.max(least, Math.ceil(v / 500) / 2));
  const up = squares(above, 1);
  const down = squares(below, 0.5);
  const perStrip = Math.max(1, Math.round(secondsPerStrip * rate));
  const strips: EcgStrip[] = [];
  for (let start = 0; start < microvolts.length; start += perStrip) {
    // One sample more, so the line meets the next strip.
    const end = Math.min(microvolts.length, start + perStrip + 1);
    let path = "";
    for (let i = start; i < end; i++) {
      const x = ((i - start) / rate) * MM_PER_SECOND;
      const y = (up - (microvolts[i]! - middle) / 1000) * MM_PER_MV;
      path += `${i === start ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    strips.push({ from: start / rate, to: Math.min(microvolts.length, start + perStrip) / rate, path });
  }
  return {
    strips,
    width: secondsPerStrip * MM_PER_SECOND,
    height: (up + down) * MM_PER_MV,
    cut: above > up * 1000 || below > down * 1000,
  };
}

/** "30 seconds". */
export function ecgSeconds(e: Pick<EcgRecording, "samples" | "rate">): string {
  const s = Math.round((e.samples / e.rate) * 10) / 10;
  return `${s} ${s === 1 ? "second" : "seconds"}`;
}

// ---- For Brain -------------------------------------------------------------------------------------

/** What Brain may know: the date, where it is from and the quoted result. Never the trace, the file or the note. */
export interface EcgForBrain {
  date: string;
  source: string;
  result?: string;
  symptoms?: string;
}

const BRAIN_LIMIT = 20;

export function ecgsForBrain(list: readonly EcgEntry[]): EcgForBrain[] {
  return sortEcgs(list)
    .slice(0, BRAIN_LIMIT)
    .map((e) => ({
      date: e.date,
      source: e.source,
      ...(e.result ? { result: e.result } : {}),
      ...(e.kind === "recording" && e.symptoms ? { symptoms: e.symptoms } : {}),
    }));
}

/** The same list as the local server receives it: checked again, and stripped of anything else. */
export function parseEcgsForBrain(v: unknown): EcgForBrain[] {
  if (!Array.isArray(v)) return [];
  const out: EcgForBrain[] = [];
  for (const row of v.slice(0, BRAIN_LIMIT)) {
    const e = (typeof row === "object" && row !== null ? row : {}) as Record<string, unknown>;
    if (typeof e.date !== "string" || !isIsoDate(e.date) || !text(e.source, LIMITS.source)) continue;
    out.push({
      date: e.date,
      source: e.source,
      ...(text(e.result, LIMITS.result) ? { result: e.result } : {}),
      ...(text(e.symptoms, LIMITS.symptoms) ? { symptoms: e.symptoms } : {}),
    });
  }
  return out;
}
