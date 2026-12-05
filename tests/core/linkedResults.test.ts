import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { NutrientDef } from "@bt/shared/core/nutrients";
import { linkedResults, type Plan } from "@bt/shared/core/plans";
import type { Measurement } from "@bt/shared/core/types";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "..", "..", "knowledge", "nutrients");
const nutrients = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as NutrientDef);
let n = 0;
const m = (biomarkerId: string, value: number, date: string): Measurement => ({
  id: `m${n++}`,
  biomarkerId,
  value,
  originalValue: value,
  originalUnit: "x",
  date,
  source: "manual",
});
const item = (id: string, label: string) => ({ id, label, category: "supplement" as const, when: "morning" as const });

describe("linkedResults", () => {
  const plan = { items: [item("a", "Vitamin D3"), item("b", "Iron bisglycinate"), item("c", "Iodine"), item("d", "Creatine"), item("e", "Vitamin D")] } as Pick<
    Plan,
    "items" | "active"
  >;
  const ms = [m("vitamin_d", 40, "2025-01-10"), m("vitamin_d", 70, "2025-08-10"), m("ferritin", 20, "2025-08-10")];
  it("links vitamin and mineral items to their own test, once each; none for iodine or non-nutrients", () => {
    const r = linkedResults(plan, nutrients, ms);
    expect(r.map((x) => [x.item.id, x.markerId, x.latest?.value])).toEqual([
      ["a", "vitamin_d", 70],
      ["b", "ferritin", 20],
    ]);
  });
  it("while running: the last result before the start and the latest since", () => {
    const r = linkedResults({ ...plan, active: { since: "2025-03-01", habitIds: [] } }, nutrients, ms);
    expect(r[0]).toMatchObject({ before: { value: 40 }, since: { value: 70 } });
    expect(r[1]!.before).toBeUndefined();
  });
});
