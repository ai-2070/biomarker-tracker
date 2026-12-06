// The skills Brain can read (read_skill) and lists in its prompt. The host says where they come from: the
// local server reads skills/ and the person's own from disk (apps/server/skills.ts), the Android app has the
// bundled ones in the page. Which are switched off is the host's setting.
import type { Skill } from "../core/skills";

export interface SkillSource {
  /** Every skill, bundled and the person's own. */
  all(): Skill[];
  /** Ids the person switched off. */
  off(): readonly string[];
}

let source: SkillSource = { all: () => [], off: () => [] };

export function setSkillSource(s: SkillSource): void {
  source = s;
}

export function allSkills(): Skill[] {
  return source.all();
}

export function enabledSkills(): Skill[] {
  const off = new Set(source.off());
  return source.all().filter((s) => !off.has(s.id));
}

export function getSkill(id: string): Skill | undefined {
  return source.all().find((s) => s.id === id);
}
