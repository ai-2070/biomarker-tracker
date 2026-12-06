// Brain's knowledge and skills in the Android app: the same files the server reads from disk, here from the
// page's bundled modules. The large ones (the full food table, life tables, the mortality model) load the
// first time a question is asked.

import biomarkers from "virtual:knowledge/biomarkers";
import evidence from "virtual:knowledge/evidence";
import fitness from "virtual:knowledge/fitness";
import groups from "virtual:knowledge/groups";
import lifestyle from "virtual:knowledge/lifestyle";
import nutrients from "virtual:knowledge/nutrients";
import wholefoods from "virtual:knowledge/wholefoods";
import skillFiles from "virtual:skills";
import { setKnowledgeSource } from "@bt/shared/brain/knowledge";
import { setSkillSource } from "@bt/shared/brain/skills";
import { parseSkill, type Skill } from "@bt/shared/core/skills";
import foodTable from "../../../../../knowledge/foods/cofid-foods.json";
import pretest from "../../../../../knowledge/pretest/notes.json";
import { phoneSettings } from "./settings";

const FOLDERS: Record<string, Record<string, unknown>> = { biomarkers, evidence, fitness, groups, lifestyle, nutrients, wholefoods };

/** The bundled skills (the phone app has no folder for the person's own). */
export const BUNDLED_SKILLS: Skill[] = Object.entries(skillFiles)
  .flatMap(([id, markdown]): Skill[] => {
    const r = parseSkill(markdown);
    return r.ok ? [{ id, name: r.name, description: r.description, body: r.body, source: "bundled" }] : [];
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const OWN = "bt:brain-skills";

/** The person's own skills on this phone (Settings → Skills), as their SKILL.md text by id. */
export function ownSkillFiles(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(OWN) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}
export const saveOwnSkillFiles = (files: Record<string, string>) => localStorage.setItem(OWN, JSON.stringify(files));

/** Bundled skills, then the person's own (which can't replace a bundled one). */
export function allSkills(): Skill[] {
  const ids = new Set(BUNDLED_SKILLS.map((s) => s.id));
  const own = Object.entries(ownSkillFiles()).flatMap(([id, markdown]): Skill[] => {
    const r = parseSkill(markdown);
    return r.ok && !ids.has(id) ? [{ id, name: r.name, description: r.description, body: r.body, source: "custom" }] : [];
  });
  return [...BUNDLED_SKILLS, ...own].sort((a, b) => a.name.localeCompare(b.name));
}

setSkillSource({ all: allSkills, off: () => phoneSettings().skillsOff });

let loading: Promise<void> | undefined;

/** Loads the knowledge base for Brain's tools (once). */
export function loadKnowledge(): Promise<void> {
  loading ??= (async () => {
    const [all, tables, mortality] = await Promise.all([
      import("../../../../../knowledge/foods/cofid-all.json"),
      import("../../../../../knowledge/lifetables/countries.json"),
      import("../../../../../knowledge/models/mortality.json"),
    ]);
    const files: Record<string, unknown> = {
      "foods/cofid-foods.json": foodTable,
      "foods/cofid-all.json": all.default,
      "lifetables/countries.json": tables.default,
      "models/mortality.json": mortality.default,
      "pretest/notes.json": pretest,
    };
    setKnowledgeSource({
      folder: (name) => Object.values(FOLDERS[name] ?? {}),
      file: (path) => files[path],
    });
  })();
  return loading;
}
