// Apple Watch ECGs in an Apple Health export: one CSV per recording in `electrocardiograms/`. Ten "name,value" lines
// (Name, Date of Birth, Recorded Date, Classification, Symptoms, Software Version, Device, Sample Rate, Lead, Unit),
// blank lines, then one voltage a line, written with a decimal point or a decimal comma ("153,787" is 153.787).
// The labels are translated with the phone's language, so they are taken by their order when they aren't English.
// The person's name and birth date are read past and never kept.
import { isIsoDate } from "../dates";
import { ECG_TEXT_LIMITS, type EcgRecording, ecgError, encodeWave, MAX_MICROVOLTS, MAX_RATE, MAX_SAMPLES, MIN_RATE } from "../ecg";

const FIELDS = ["name", "date of birth", "recorded date", "classification", "symptoms", "software version", "device", "sample rate", "lead", "unit"] as const;
type Field = (typeof FIELDS)[number];

/** How many microvolts one of the file's unit is. The micro sign is written with two different characters. */
const UNIT: Record<string, number> = { µv: 1, μv: 1, uv: 1, mcv: 1, mv: 1000, v: 1_000_000 };

/** Largest file read: a 30-second recording is about 120 KB. */
export const MAX_ECG_FILE = 8_000_000;

/** Whether a file in an export is one of these, by its path. */
export const isAppleEcgPath = (path: string): boolean =>
  /\.csv$/i.test(path) && (/(^|[\\/])electrocardiograms[\\/]/i.test(path) || /(^|[\\/])ecg_\d{4}-\d\d-\d\d[^\\/]*$/i.test(path));

/** A number with a decimal point or comma, and perhaps thousands separators of the other kind. */
function number(raw: string): number | undefined {
  let s = raw.trim().replace(/−/g, "-");
  if (!/^[+-]?[\d.,]*\d[\d.,]*(e[+-]?\d+)?$/i.test(s)) return undefined;
  // The last separator is the decimal one; the other kind only groups thousands.
  if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replaceAll(".", "").replace(",", ".");
  else s = s.replaceAll(",", "");
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** One header line's cells, with quotes ("Watch6,14"). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted && c === '"' && line[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) {
      out.push(cell);
      cell = "";
    } else cell += c;
  }
  out.push(cell);
  return out.map((x) => x.trim());
}

/** "2025-01-15 00:05:27 +0100" (or with am/pm): the watch's own clock and offset. Never guessed. */
function moment(raw: string): { date: string; time: string; recordedAt: string; epoch: number } | undefined {
  const m = /^(\d{4}-\d\d-\d\d) (\d{1,2}):(\d\d):(\d\d) ?([ap]\.?m\.?)? ?([+-])(\d\d):?(\d\d)$/i.exec(raw.replace(/\s+/g, " ").trim());
  if (!m) return undefined;
  const date = m[1]!;
  let hour = Number(m[2]);
  if (m[5]) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (/^p/i.test(m[5]) ? 12 : 0);
  }
  if (!isIsoDate(date) || hour > 23 || Number(m[3]) > 59 || Number(m[4]) > 59 || Number(m[7]) > 14 || Number(m[8]) > 59) return undefined;
  const time = `${String(hour).padStart(2, "0")}:${m[3]}`;
  const recordedAt = `${date}T${time}:${m[4]}${m[6]}${m[7]}:${m[8]}`;
  return { date, time, recordedAt, epoch: Math.floor(Date.parse(recordedAt) / 1000) };
}

/** One line of at most `max` characters, or undefined when empty. */
function short(v: string | undefined, max: number): string | undefined {
  const s = Array.from((v ?? "").replace(/\s+/g, " "))
    .filter((c) => c >= " " && c !== "\u007f")
    .join("")
    .trim()
    .slice(0, max)
    .trim();
  return s || undefined;
}

/** Reads one file, or says in plain words why it can't be. Nothing is filled in that the file doesn't say. */
export function parseAppleEcg(csv: string): { ok: true; ecg: EcgRecording } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  const lines = csv.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const head: { label: string; value: string }[] = [];
  let at = 0;
  for (; at < lines.length && head.length < 30; at++) {
    const line = lines[at]!;
    if (!line.trim()) continue;
    // The samples start: a line that is only a number.
    if (number(line) !== undefined) break;
    const c = cells(line);
    head.push({ label: c[0]!, value: c.slice(1).filter(Boolean).join(",") });
  }
  const value = new Map<Field, string>();
  for (const h of head) {
    const label = h.label.toLowerCase() as Field;
    if (FIELDS.includes(label)) value.set(label, h.value);
  }
  // Another language: Apple's order.
  if (!value.has("recorded date") && head.length >= FIELDS.length) for (const [i, f] of FIELDS.entries()) value.set(f, head[i]!.value);
  value.delete("name");
  value.delete("date of birth");

  const when = moment(value.get("recorded date") ?? "");
  if (!when) return bad("no recording date in it could be read");
  const rate = number(/[\d.,]*\d/.exec(value.get("sample rate") ?? "")?.[0] ?? "");
  if (rate === undefined || rate < MIN_RATE || rate > MAX_RATE) return bad("its sample rate couldn't be read");
  const scale = UNIT[(value.get("unit") ?? "").toLowerCase()];
  if (!scale) return bad("its unit isn't one this app knows");

  const microvolts: number[] = [];
  for (; at < lines.length; at++) {
    const line = lines[at]!;
    if (!line.trim()) continue;
    const n = number(line);
    if (n === undefined) return bad("a voltage in it couldn't be read");
    const v = Math.round(n * scale);
    if (Math.abs(v) > MAX_MICROVOLTS) return bad("a voltage in it is impossible");
    if (microvolts.length >= MAX_SAMPLES) return bad("it is too long");
    microvolts.push(v);
  }
  if (microvolts.length < rate) return bad("it has less than a second of recording");

  const result = short(value.get("classification"), ECG_TEXT_LIMITS.result);
  const symptoms = short(value.get("symptoms"), ECG_TEXT_LIMITS.symptoms);
  const device = short(value.get("device"), ECG_TEXT_LIMITS.device);
  const software = short(value.get("software version"), ECG_TEXT_LIMITS.software);
  const lead = short(value.get("lead"), ECG_TEXT_LIMITS.lead);
  const ecg: EcgRecording = {
    // The moment it was recorded: the same recording in a later export is the same entry.
    id: `apple-${when.epoch}`,
    kind: "recording",
    date: when.date,
    time: when.time,
    recordedAt: when.recordedAt,
    source: "Apple Watch",
    ...(result ? { result } : {}),
    ...(symptoms ? { symptoms } : {}),
    ...(device ? { device } : {}),
    ...(software ? { software } : {}),
    ...(lead ? { lead } : {}),
    rate,
    samples: microvolts.length,
    wave: encodeWave(microvolts),
  };
  const problem = ecgError(ecg);
  return problem ? bad(problem) : { ok: true, ecg };
}
