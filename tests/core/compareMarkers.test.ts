import { readdirSync } from "node:fs";
import { join } from "node:path";
import { COMPARE_PAIRS, compareSuggestions, sharedExtent } from "@bt/shared/core/compareMarkers";
import { describe, expect, it } from "vitest";

const markerIds = new Set(readdirSync(join(__dirname, "..", "..", "knowledge", "biomarkers")).map((f) => f.replace(".json", "")));

describe("compareSuggestions", () => {
  const groups = [{ markers: ["triglycerides", "hdl", "ldl"] }];
  it("lists the pairs first, then the markers read with it, only those with results", () => {
    const have = new Set(["weight", "hdl", "ldl", "triglycerides", "steps"]);
    expect(compareSuggestions("triglycerides", groups, have)).toEqual(["weight", "hdl", "ldl"]);
    expect(compareSuggestions("weight", groups, have)).toEqual(["triglycerides", "hdl", "steps"]);
  });
  it("never suggests the marker itself and stops at the limit", () => {
    const have = new Set([...markerIds]);
    const s = compareSuggestions("weight", groups, have, 3);
    expect(s).toHaveLength(3);
    expect(s).not.toContain("weight");
  });
  it("every pair names real markers", () => {
    for (const [a, bs] of COMPARE_PAIRS) for (const id of [a, ...bs]) expect(markerIds.has(id), id).toBe(true);
  });
});

describe("sharedExtent", () => {
  it("covers both lists", () => {
    expect(sharedExtent([{ date: "2024-03-01" }, { date: "2025-01-01" }], [{ date: "2023-05-01" }])).toEqual({ first: "2023-05-01", last: "2025-01-01" });
    expect(sharedExtent([], [])).toBeUndefined();
  });
});
