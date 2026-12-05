import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { markerConnections } from "@bt/shared/core/connections";
import type { MarkerGroupDef } from "@bt/shared/core/markerGroups";
import { directStatusMarker, type NutrientDef } from "@bt/shared/core/nutrients";
import type { EvidenceClaim } from "@bt/shared/core/types";
import { describe, expect, it } from "vitest";

const K = join(__dirname, "..", "..", "knowledge");
const read = <T>(dir: string) =>
  readdirSync(join(K, dir))
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(K, dir, f), "utf8")) as T);
const kb = {
  evidence: read<EvidenceClaim>("evidence"),
  nutrients: read<NutrientDef>("nutrients"),
  foods: read<{ id: string; name: string; markers: string[] }>("wholefoods"),
  lifestyle: read<{ id: string; name: string; markers: string[] }>("lifestyle"),
  groups: read<MarkerGroupDef>("groups"),
};

describe("markerConnections", () => {
  it("creatinine: changed by creatine (test skew), read with the kidneys, feeds PhenoAge and eGFR", () => {
    const c = markerConnections("creatinine", kb);
    expect(c.changedBy.some((x) => x.kind === "test-skew" && x.id === "creatine")).toBe(true);
    expect(c.readWith.map((g) => g.id)).toContain("kidneys");
    expect(c.readWith.every((g) => !g.markers.includes("creatinine"))).toBe(true);
    expect(c.feedsInto.map((f) => f.id)).toEqual(expect.arrayContaining(["phenoage", "egfr_cr", "egfr_cr_cys"]));
  });
  it("ferritin measures iron and has graded levers", () => {
    const c = markerConnections("ferritin", kb);
    expect(c.measures.map((n) => n.id)).toContain("iron");
    const ev = c.changedBy.filter((x) => x.kind === "evidence");
    expect(ev.length).toBeGreaterThan(0);
    expect(ev.every((x) => /evidence · when (low|high)$/.test(x.detail!))).toBe(true);
  });
  it("eGFR is worked out from creatinine and cystatin C; weight feeds heart age", () => {
    expect(
      markerConnections("egfr", kb)
        .changedBy.filter((x) => x.kind === "calculated-from")
        .map((x) => x.id)
        .sort(),
    ).toEqual(["creatinine", "cystatin_c"]);
    expect(markerConnections("weight", kb).feedsInto.map((f) => f.kind)).toContain("heart-age");
  });
  it("a marker nothing points to has empty lists, never invented ones", () => {
    const c = markerConnections("no_such_marker", kb);
    expect(c).toEqual({ marker: "no_such_marker", measures: [], changedBy: [], readWith: [], feedsInto: [] });
  });
});

describe("directStatusMarker", () => {
  it("is the nutrient's own test, never a test read alongside, and none for iodine", () => {
    const byId = new Map(kb.nutrients.map((n) => [n.id, n]));
    expect(directStatusMarker(byId.get("iron")!)).toBe("ferritin");
    expect(directStatusMarker(byId.get("vitamin_b12")!)).toBe("b12");
    expect(directStatusMarker(byId.get("iodine")!)).toBeUndefined();
    expect(kb.nutrients.map(directStatusMarker)).not.toContain("creatinine");
  });
});
