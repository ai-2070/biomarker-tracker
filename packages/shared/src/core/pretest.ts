import { addDays } from "./dates";
import { DIAGNOSING } from "./markerGroups";
import { citationErrors, PRESCRIBING } from "./nutrients";
import { sortByDate } from "./trends";
import type { Citation, Measurement, ProtocolEntry } from "./types";

/**
 * What happened in the days before a blood test that is known to shift some results (the user's request,
 * 2026-12-05): hard exercise (CK, AST, ALT, creatinine, CRP, white cells) and short sleep (insulin
 * sensitivity, CRP after several nights, testosterone after a week). The notes come from
 * /knowledge/pretest/notes.json, each with sources; this file decides from the person's own data when one
 * applies, and each trigger follows what the studies did:
 * - "short-night": the night before under 5 h (the single-night studies allowed 3 to 4.25 h);
 * - "short-nights": at least 3 of the 4 nights before under 5 h (CRP rose after ~4.3 h for 3+ nights);
 * - "short-week": the 7 nights before averaging 5 h or less, at least 5 recorded (Leproult 2011: 5 h);
 * - "exertion" within the note's days: a habit with an exercise word ticked that day, or a day with at
 *   least twice the person's usual active minutes or steps (median of the 28 days before, at least 14).
 *   No study gives a threshold for device data, so the doubling is the app's choice and is said so.
 * A note is only shown when the test has one of its markers. Sleep is dated by the morning woken up.
 */

export type PretestTrigger = "exertion" | "short-night" | "short-nights" | "short-week";

export interface PretestNote {
  id: string;
  trigger: PretestTrigger;
  /** For exertion: days before the test that count (7 = the 7 days before). */
  withinDays?: number;
  markers: string[];
  text: string;
  sources: Citation[];
}

export interface PretestKnowledge {
  exertionWords: string[];
  notes: PretestNote[];
}

export const SHORT_SLEEP_HOURS = 5;
const TRIGGERS: readonly PretestTrigger[] = ["exertion", "short-night", "short-nights", "short-week"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Problems with the notes file; empty means valid. */
export function validatePretest(v: unknown, markerIds?: ReadonlySet<string>): string[] {
  if (!isObj(v)) return ["file is not an object"];
  const errs: string[] = [];
  if (!Array.isArray(v.exertionWords) || !v.exertionWords.every(isStr) || v.exertionWords.length === 0) errs.push("exertionWords must list words");
  if (!Array.isArray(v.notes) || v.notes.length === 0) return [...errs, "notes must be a list"];
  const ids = new Set<string>();
  v.notes.forEach((n, i) => {
    const at = `note ${i + 1}`;
    if (!isObj(n)) return errs.push(`${at} is not an object`);
    if (!isStr(n.id) || ids.has(n.id)) errs.push(`${at} needs a unique id`);
    else ids.add(n.id);
    if (!TRIGGERS.includes(n.trigger as PretestTrigger)) errs.push(`${at} has an unknown trigger`);
    if (n.trigger === "exertion" && !(typeof n.withinDays === "number" && n.withinDays >= 1 && n.withinDays <= 14)) errs.push(`${at} needs withinDays 1-14`);
    if (!Array.isArray(n.markers) || n.markers.length === 0 || !n.markers.every(isStr)) errs.push(`${at} needs markers`);
    else if (markerIds) for (const m of n.markers as string[]) if (!markerIds.has(m)) errs.push(`${at} names unknown marker ${m}`);
    if (!(isStr(n.text) && n.text.length >= 60 && n.text.length <= 300)) errs.push(`${at} text must be 60-300 characters`);
    else {
      if (PRESCRIBING.test(n.text)) errs.push(`${at} prescribing wording`);
      if (DIAGNOSING.test(n.text)) errs.push(`${at} diagnosing wording`);
      if (/—/.test(n.text)) errs.push(`${at} em dash`);
    }
    errs.push(...citationErrors(n.sources, at));
  });
  return errs;
}

export interface PretestFinding {
  noteId: string;
  /** The note's markers that this test has. */
  markers: string[];
  /** What the person's data showed, e.g. "Your device recorded 4 h 40 min of sleep the night before this test." */
  fact: string;
  text: string;
  sources: Citation[];
}

/** "4 h 40 min". */
export function hoursText(h: number): string {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

/** One value per day for a daily measurement (the last saved wins). */
function byDay(measurements: readonly Measurement[], id: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of sortByDate(measurements.filter((x) => x.biomarkerId === id && !x.qualifier))) out.set(m.date, m.value);
  return out;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

interface Exertion {
  date: string;
  fact: string;
}

/** Days before `date` (most recent first) with a ticked exercise habit or at least twice the usual activity. */
function exertionDays(
  date: string,
  maxDays: number,
  measurements: readonly Measurement[],
  protocols: readonly ProtocolEntry[],
  checkIns: readonly { habitId: string; date: string; items?: string[] }[],
  words: readonly string[],
  fmt: (iso: string) => string,
): Exertion[] {
  const hasWord = (label: string) => {
    const l = ` ${label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
    return words.some((w) => l.includes(` ${w.toLowerCase()} `));
  };
  const out: Exertion[] = [];
  const series = (["active_minutes", "steps"] as const).map((id) => ({ id, days: byDay(measurements, id) }));
  for (let back = 1; back <= maxDays; back++) {
    const day = addDays(date, -back);
    const ticked = checkIns
      .filter((c) => c.date === day)
      .flatMap((c) => {
        const p = protocols.find((x) => x.id === c.habitId);
        if (!p) return [];
        const items = (p.plan?.items ?? []).filter((i) => (c.items ?? []).includes(i.id) && hasWord(i.label)).map((i) => i.label);
        return hasWord(p.label) && !p.plan?.items?.length ? [p.label] : items;
      });
    if (ticked.length) {
      out.push({ date: day, fact: `You ticked "${ticked[0]}" on ${fmt(day)}.` });
      continue;
    }
    for (const { id, days } of series) {
      const v = days.get(day);
      if (v === undefined) continue;
      const before = [...days].filter(([d]) => d < day && d >= addDays(day, -28)).map(([, x]) => x);
      if (before.length < 14) continue;
      const usual = median(before);
      if (usual > 0 && v >= 2 * usual) {
        const what = id === "steps" ? `${Math.round(v).toLocaleString("en-US")} steps` : `${Math.round(v)} active minutes`;
        out.push({
          date: day,
          fact: `Your device recorded ${what} on ${fmt(day)}, more than twice your usual day (the app's own rule of thumb, not a published limit).`,
        });
        break;
      }
    }
  }
  return out;
}

export function pretestFindings(input: {
  date: string;
  /** Marker ids measured in this test. */
  testMarkers: ReadonlySet<string>;
  measurements: readonly Measurement[];
  protocols: readonly ProtocolEntry[];
  checkIns?: readonly { habitId: string; date: string; items?: string[] }[];
  knowledge: PretestKnowledge;
  formatDate?: (iso: string) => string;
}): PretestFinding[] {
  const { date, testMarkers, measurements, protocols, knowledge } = input;
  const fmt = input.formatDate ?? ((d: string) => d);
  const notes = knowledge.notes.filter((n) => n.markers.some((m) => testMarkers.has(m)));
  if (notes.length === 0) return [];

  const sleep = byDay(measurements, "sleep_duration");
  const night = sleep.get(date);
  const last4 = [0, 1, 2, 3].map((b) => sleep.get(addDays(date, -b))).filter((x): x is number => x !== undefined);
  const last7 = [0, 1, 2, 3, 4, 5, 6].map((b) => sleep.get(addDays(date, -b))).filter((x): x is number => x !== undefined);
  const facts: Record<Exclude<PretestTrigger, "exertion">, string | undefined> = {
    "short-night":
      night !== undefined && night < SHORT_SLEEP_HOURS ? `Your device recorded ${hoursText(night)} of sleep the night before this test.` : undefined,
    "short-nights":
      last4.filter((h) => h < SHORT_SLEEP_HOURS).length >= 3
        ? `Your device recorded under ${SHORT_SLEEP_HOURS} hours of sleep on ${last4.filter((h) => h < SHORT_SLEEP_HOURS).length} of the 4 nights before this test.`
        : undefined,
    "short-week":
      last7.length >= 5 && last7.reduce((s, h) => s + h, 0) / last7.length <= SHORT_SLEEP_HOURS
        ? `Your device recorded an average of ${hoursText(last7.reduce((s, h) => s + h, 0) / last7.length)} of sleep over the nights in the week before this test.`
        : undefined,
  };
  const maxDays = Math.max(0, ...notes.filter((n) => n.trigger === "exertion").map((n) => n.withinDays ?? 0));
  const exertion = maxDays ? exertionDays(date, maxDays, measurements, protocols, input.checkIns ?? [], knowledge.exertionWords, fmt) : [];

  return notes.flatMap((n) => {
    const fact = n.trigger === "exertion" ? exertion.find((e) => e.date >= addDays(date, -(n.withinDays ?? 0)))?.fact : facts[n.trigger];
    return fact ? [{ noteId: n.id, markers: n.markers.filter((m) => testMarkers.has(m)), fact, text: n.text, sources: n.sources }] : [];
  });
}
