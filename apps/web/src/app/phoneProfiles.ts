import { PROFILE_PART_NAMES, type ProfileData, type ProfileSummary } from "@bt/shared/api/types";
import type { Profile } from "@bt/shared/core/types";
import Dexie, { type Table } from "dexie";

/**
 * Profiles on the phone (the Android app, docs/mobile.md): the same operations the desktop's local server
 * offers for profile folders (list, create, open, save, delete), kept in the phone's own storage. Each
 * profile is stored as its parts, like the files of a profile folder, so the page's working copy, the
 * profile switcher and later the sync with the desktop work the same way on both.
 */

interface StoredProfile {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Each part as JSON text: person, measurements, protocols… (PROFILE_PART_NAMES). */
  parts: Record<string, string>;
}

class PhoneStore extends Dexie {
  profiles!: Table<StoredProfile, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  constructor() {
    super("biomarker-tracker-phone-profiles");
    this.version(1).stores({ profiles: "id", meta: "key" });
  }
}

let store: PhoneStore | undefined;
const db = () => (store ??= new PhoneStore());

const EMPTY: Omit<ProfileData, "person"> = { measurements: [], protocols: [], experiments: [], plans: [], meals: [], checkins: [], ecgs: [], settings: {} };

/** The same id style as the desktop's folders: a slug of the name and four hex digits. */
export function profileId(name: string, taken: ReadonlySet<string>): string {
  const slug =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "profile";
  for (;;) {
    const id = `${slug}-${Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, "0")}`;
    if (!taken.has(id)) return id;
  }
}

function summary(p: StoredProfile): ProfileSummary {
  const person = JSON.parse(p.parts.person ?? "{}") as Profile;
  const ms = JSON.parse(p.parts.measurements ?? "[]") as { date: string }[];
  return {
    id: p.id,
    person,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    results: ms.length,
    lastResult: ms.reduce<string | null>((d, m) => (!d || m.date > d ? m.date : d), null),
    files: 0,
    folder: "",
  };
}

const partsOf = (data: Partial<ProfileData>): Record<string, string> =>
  Object.fromEntries(PROFILE_PART_NAMES.filter((k) => data[k] !== undefined).map((k) => [k, JSON.stringify(data[k])]));

export const phoneProfiles = {
  async list(): Promise<{ profiles: ProfileSummary[]; active: string | null }> {
    const [all, active] = await Promise.all([db().profiles.toArray(), db().meta.get("active")]);
    const profiles = all.map(summary).sort((a, b) => (a.person.name ?? a.id).localeCompare(b.person.name ?? b.id));
    const id = typeof active?.value === "string" && profiles.some((p) => p.id === active.value) ? active.value : null;
    return { profiles, active: id };
  },

  async create(data: Partial<ProfileData> & { person: Profile }): Promise<{ profile: ProfileSummary }> {
    const now = new Date().toISOString();
    const taken = new Set(await db().profiles.toCollection().primaryKeys());
    const p: StoredProfile = { id: profileId(data.person.name ?? "", taken), createdAt: now, updatedAt: now, parts: partsOf({ ...EMPTY, ...data }) };
    await db().transaction("rw", db().profiles, db().meta, async () => {
      await db().profiles.add(p);
      await db().meta.put({ key: "active", value: p.id });
    });
    return { profile: summary(p) };
  },

  async setActive(id: string): Promise<void> {
    if (!(await db().profiles.get(id))) throw new Error("No profile with that name.");
    await db().meta.put({ key: "active", value: id });
  },

  async data(id: string): Promise<ProfileData> {
    const p = await db().profiles.get(id);
    if (!p) throw new Error("No profile with that name.");
    const parse = <K extends keyof ProfileData>(k: K): ProfileData[K] =>
      (p.parts[k] ? JSON.parse(p.parts[k]) : ((EMPTY as ProfileData)[k] ?? {})) as ProfileData[K];
    return Object.fromEntries(PROFILE_PART_NAMES.map((k) => [k, parse(k)])) as unknown as ProfileData;
  },

  async save(id: string, data: ProfileData): Promise<void> {
    await this.saveParts(id, data as unknown as Record<string, unknown>);
  },

  /** Replaces the given parts; the others stay as they are. */
  async saveParts(id: string, parts: Record<string, unknown>): Promise<void> {
    await db().transaction("rw", db().profiles, async () => {
      const p = await db().profiles.get(id);
      if (!p) throw new Error("No profile with that name.");
      const next = { ...p.parts };
      for (const [k, v] of Object.entries(parts)) if ((PROFILE_PART_NAMES as readonly string[]).includes(k)) next[k] = JSON.stringify(v);
      await db().profiles.put({ ...p, parts: next, updatedAt: new Date().toISOString() });
    });
  },

  async remove(id: string): Promise<{ active: string | null }> {
    return db().transaction("rw", db().profiles, db().meta, async () => {
      await db().profiles.delete(id);
      const active = await db().meta.get("active");
      if (active?.value === id) await db().meta.delete("active");
      return { active: active?.value === id ? null : typeof active?.value === "string" ? active.value : null };
    });
  },
};
