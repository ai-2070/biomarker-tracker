import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CALC_IDS, CALCS } from "@bt/shared/core/markerCalcs";
import { DIAGNOSING, groupsWith, groupText, type MarkerGroupDef, validateMarkerGroup } from "@bt/shared/core/markerGroups";
import { PRESCRIBING } from "@bt/shared/core/nutrients";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "knowledge");
const markerIds = new Set(readdirSync(join(ROOT, "biomarkers")).map((f) => f.replace(".json", "")));
const files = readdirSync(join(ROOT, "groups")).filter((f) => f.endsWith(".json"));
const groups = files.map((f) => JSON.parse(readFileSync(join(ROOT, "groups", f), "utf8")) as MarkerGroupDef);

describe("marker groups (knowledge/groups)", () => {
  it("has the groups the app links to", () => {
    expect(groups.map((g) => g.id).sort()).toEqual(
      [
        "b12_folate",
        "blood_count",
        "blood_fats",
        "blood_sugar",
        "bone_minerals",
        "inflammation",
        "iron",
        "kidneys",
        "liver",
        "sex_hormones",
        "thyroid",
        "waist_and_metabolism",
      ].sort(),
    );
  });

  for (const [i, g] of groups.entries()) {
    describe(files[i]!, () => {
      it("is valid, with known markers", () => {
        expect(validateMarkerGroup(g, markerIds)).toEqual([]);
        expect(`${g.id}.json`).toBe(files[i]);
      });
      it("never prescribes or diagnoses", () => {
        for (const t of groupText(g)) {
          expect(t, t).not.toMatch(PRESCRIBING);
          expect(t, t).not.toMatch(DIAGNOSING);
        }
      });
      it("shows a calculation only with all its inputs among its markers or known elsewhere", () => {
        for (const c of g.calculations) {
          const def = CALCS[c as (typeof CALC_IDS)[number]];
          for (const input of def.inputs) expect(markerIds.has(input)).toBe(true);
          if (def.equals) expect(g.markers).toContain(def.equals);
        }
      });
    });
  }

  it("every calculation belongs to exactly one group", () => {
    for (const c of CALC_IDS) expect(groups.filter((g) => g.calculations.includes(c)).map((g) => g.id)).toHaveLength(1);
  });

  it("every PhenoAge, kidney and lipid marker is in at least one group", () => {
    for (const id of [
      "ferritin",
      "crp_hs",
      "creatinine",
      "cystatin_c",
      "egfr",
      "tsh",
      "ldl",
      "hdl",
      "triglycerides",
      "glucose",
      "hba1c",
      "albumin",
      "alp",
      "mcv",
      "rdw",
    ])
      expect(groupsWith(groups, id).length, id).toBeGreaterThan(0);
  });

  it("the validator rejects wording about the reader", () => {
    const g = groups[0]!;
    const bad = { ...g, cautions: ["If this is your result, you have low iron and you should take iron daily."] };
    expect(validateMarkerGroup(bad, markerIds).some((e) => e.startsWith("prescribing") || e.startsWith("diagnosing"))).toBe(true);
  });
});
