import { PHENOAGE_STEPS, type PhenoAgeInput, phenoAgeChange } from "@bt/shared/core/ageParts";
import type { PhenoAgeDraw } from "@bt/shared/core/phenoageDraws";
import { useState } from "react";
import { formatDate, formatYears, showValue } from "../../format";
import { BIOMARKER_MAP, fullName } from "../../knowledge";
import { href } from "../../router";
import { signedYears, YearParts } from "../AgeParts";
import { More } from "../disclosure";
import { SimpleSelect } from "../UnitSelect";
import { Card } from "../ui";

/** "Albumin" or "Calendar age (time passed)". */
export function phenoInputName(input: PhenoAgeInput): string {
  if (input === "age") return "Calendar age (time passed)";
  return fullName(BIOMARKER_MAP.get(input)!);
}

function fromTo(input: PhenoAgeInput, from: number, to: number): string {
  if (input === "age") return `${formatYears(from)} → ${formatYears(to)} years`;
  const def = BIOMARKER_MAP.get(input)!;
  return `${showValue(def, from, def.canonicalUnit)} → ${showValue(def, to, def.canonicalUnit)} ${def.canonicalUnit}`;
}

/**
 * What moved PhenoAge between two complete blood tests, split exactly into its inputs (`phenoAgeChange`):
 * PhenoAge is a straight line in its weighted sum, so the parts add up to the change with nothing estimated.
 */
export function PhenoAgeChange({ draws }: { draws: readonly PhenoAgeDraw[] }) {
  const ok = draws.filter((d) => d.status === "ok" && d.inputs);
  const latest = ok.at(-1);
  const earlier = ok.slice(0, -1);
  const [from, setFrom] = useState<string | undefined>(undefined);
  if (!latest || earlier.length === 0) return <PhenoAgeSteps />;
  const before = earlier.find((d) => d.date === from) ?? earlier.at(-1)!;
  const change = phenoAgeChange(before.inputs!, latest.inputs!);
  const shown = change.parts.filter((p) => Math.abs(p.years) >= 0.05);
  const small = change.parts.length - shown.length;
  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="font-serif text-2xl font-normal">What moved it</h2>
        <p className="text-ink-2">
          PhenoAge went from {formatYears(before.phenoAge!)} to {formatYears(latest.phenoAge!)}:{" "}
          <span className="font-medium text-ink">{signedYears(change.total)}</span> between {formatDate(before.date)} and {formatDate(latest.date)}. Here is how
          much each result added or took off.
        </p>
      </div>
      {earlier.length > 1 && (
        <SimpleSelect
          label="Compare your latest test with"
          value={before.date}
          onChange={setFrom}
          options={earlier
            .slice()
            .reverse()
            .map((d) => ({ value: d.date, label: `${formatDate(d.date)} (PhenoAge ${formatYears(d.phenoAge!)})` }))}
        />
      )}
      <YearParts
        label="What each result added to PhenoAge"
        parts={shown.map((p) => ({
          key: p.input,
          label: phenoInputName(p.input),
          detail: fromTo(p.input, p.from, p.to),
          ...(p.input === "age" ? {} : { href: href({ name: "marker", id: p.input }) }),
          years: p.years,
        }))}
      />
      {small > 0 && <p className="text-sm text-ink-2">{small === 1 ? "One other result" : `${small} other results`} moved it by less than 0.05 years.</p>}
      <p className="text-sm text-ink-2">
        This is exact arithmetic on the PhenoAge formula, not an estimate: the parts add up to the change. It says which results moved the number, not why they
        moved. Many of these move with a cold, a hard workout or not fasting, and a change from one test to the next is often normal variation.
      </p>
      <PhenoAgeSteps inline />
    </Card>
  );
}

/** How many years a step in each input moves PhenoAge (the formula's weights, in units people know). */
export function PhenoAgeSteps({ inline }: { inline?: boolean }) {
  const table = (
    <table className="w-full text-left text-sm tabular-nums">
      <thead className="text-ink-2">
        <tr>
          <th className="pb-2 font-medium">A rise of</th>
          <th className="pb-2 text-right font-medium">Moves PhenoAge</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {PHENOAGE_STEPS.map((s) => (
          <tr key={s.input}>
            <td className="py-1.5 pr-3">
              {s.input === "crp_hs" ? "CRP doubling" : `${s.step} ${s.unit} in ${s.input === "age" ? "calendar age" : phenoInputName(s.input)}`}
            </td>
            <td className="py-1.5 text-right">{signedYears(s.years)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const note = (
    <p className="text-sm text-ink-2">
      From the formula's published weights. A fall moves it the same amount the other way. Each step is the same size at any starting value, except CRP, which
      counts by doubling.
    </p>
  );
  if (inline)
    return (
      <More summary="How much each result moves PhenoAge" boxed>
        <div className="flex flex-col gap-2 p-3">
          {table}
          {note}
        </div>
      </More>
    );
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-serif text-2xl font-normal">How much each result moves it</h2>
      {table}
      {note}
    </Card>
  );
}
