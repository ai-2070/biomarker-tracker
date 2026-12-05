import { compareSuggestions, sharedExtent } from "@bt/shared/core/compareMarkers";
import { CATEGORY_ORDER } from "@bt/shared/core/knowledge";
import { personalRange } from "@bt/shared/core/personalRange";
import { computeTrend, type ResolvedRange, resolveRange } from "@bt/shared/core/trends";
import type { BiomarkerDef, Measurement, Profile, ProtocolEntry } from "@bt/shared/core/types";
import { useMemo, useState } from "react";
import { displayUnitFor } from "../format";
import { useDisplayUnits, useMarkerResults, useResults } from "../hooks";
import { BIOMARKER_MAP, BIOMARKERS, fullName, MARKER_GROUPS, shortName } from "../knowledge";
import { href } from "../router";
import { Toggle } from "./chartHabits";
import { TrendChart } from "./TrendChart";
import type { SharedTimeView } from "./timeControls";
import { type Option, SimpleSelect } from "./UnitSelect";
import { Button } from "./ui";

/** A marker's range for its chart: the person's usual range when it has no population range (HRV). */
export function chartRange(def: BiomarkerDef, ms: readonly Measurement[], profile: Profile): (ResolvedRange & { from?: string }) | undefined {
  const usual = def.personalRange ? personalRange([...ms]) : undefined;
  if (usual) return { low: usual.low, high: usual.high, source: "personal", from: usual.baseline.from };
  const trend = computeTrend([...ms]);
  return resolveRange(def, trend?.latest ?? {}, profile);
}

/**
 * The marker's chart, and "Compare with…": a second marker drawn under it on the same dates (zooming or
 * moving one moves both). Side by side only, never a correlation number.
 */
export function ChartWithCompare({
  def,
  measurements,
  range,
  unit,
  profile,
  protocols,
  today,
}: {
  def: BiomarkerDef;
  measurements: Measurement[];
  range: (ResolvedRange & { from?: string }) | undefined;
  unit: string;
  profile: Profile;
  protocols: ProtocolEntry[];
  today: string;
}) {
  const [otherId, setOtherId] = useState<string | null>(null);
  const [time, setTime] = useState<Pick<SharedTimeView, "view" | "preset">>({ view: null, preset: "All" });
  const all = useResults();
  const units = useDisplayUnits();
  const other = otherId ? BIOMARKER_MAP.get(otherId) : undefined;
  // Called for the marker itself while nothing is chosen (hooks can't be conditional); ignored then.
  const otherResults = useMarkerResults(other?.id ?? def.id);
  const otherMs = other ? otherResults : undefined;

  const available = useMemo(() => new Set((all ?? []).map((m) => m.biomarkerId)), [all]);
  const suggestions = useMemo(() => compareSuggestions(def.id, MARKER_GROUPS, available), [def.id, available]);
  const options: Option[] = useMemo(
    () =>
      BIOMARKERS.filter((d) => d.id !== def.id && available.has(d.id))
        .sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.name.localeCompare(b.name))
        .map((d) => ({ value: d.id, label: shortName(d), group: d.category === "Body" ? "Body" : d.category })),
    [def.id, available],
  );

  const extent = other && otherMs?.length ? sharedExtent(measurements, otherMs) : undefined;
  const linkedTime: SharedTimeView | undefined = extent ? { extent, ...time, onChange: (view, preset) => setTime({ view, preset }) } : undefined;
  const choose = (id: string | null) => {
    setOtherId(id);
    setTime({ view: null, preset: "All" });
  };

  return (
    <>
      <TrendChart
        key={def.id}
        def={def}
        measurements={measurements}
        range={range}
        unit={unit}
        profile={profile}
        protocols={protocols}
        today={today}
        linkedTime={linkedTime}
      />
      {options.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-2">Compare with</span>
            {suggestions.map((id) => (
              <Toggle key={id} on={otherId === id} onChange={(on) => choose(on ? id : null)}>
                {shortName(BIOMARKER_MAP.get(id)!)}
              </Toggle>
            ))}
            <SimpleSelect
              compact
              label={suggestions.length ? "or" : "Any result"}
              placeholder="Choose a marker…"
              options={options}
              value={otherId && !suggestions.includes(otherId) ? otherId : null}
              onChange={choose}
            />
          </div>
        </div>
      )}
      {other && otherMs && (
        <section aria-label={`${fullName(other)}, on the same dates`} className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">
              <a href={href({ name: "marker", id: other.id })} className="text-ink underline-offset-2 hover:underline">
                {fullName(other)}
              </a>{" "}
              <span className="font-normal text-ink-2">on the same dates</span>
            </h3>
            <Button variant="quiet" onClick={() => choose(null)}>
              Stop comparing
            </Button>
          </div>
          {otherMs.length === 0 ? (
            <p className="text-ink-2">No results for {fullName(other)} yet.</p>
          ) : (
            <TrendChart
              key={`compare-${other.id}`}
              def={other}
              measurements={otherMs}
              range={chartRange(other, otherMs, profile)}
              unit={displayUnitFor(other, units[other.id])}
              profile={profile}
              today={today}
              linkedTime={linkedTime}
            />
          )}
          <p className="text-sm text-ink-2">
            Both charts show the same dates: zoom or move one and the other follows. Two lines that move together don't show that one changes the other, and
            with this many markers some pairs move together by chance, so the app shows them side by side and never works out a link.
          </p>
        </section>
      )}
    </>
  );
}
