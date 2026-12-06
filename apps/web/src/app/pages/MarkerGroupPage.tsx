import { CALCS, type CalcId, calcDisplay, calcHistory, calculate, isCalculated, resultsByDate } from "@bt/shared/core/markerCalcs";
import type { MarkerGroupDef } from "@bt/shared/core/markerGroups";
import { flagValue, isOutOfRange, resolveRange } from "@bt/shared/core/trends";
import type { BiomarkerDef, Measurement, Profile } from "@bt/shared/core/types";
import { fromCanonical } from "@bt/shared/core/units";
import { useMemo, useState } from "react";
import { More } from "../components/disclosure";
import { GroupChart, type GroupRow } from "../components/GroupChart";
import { SourceLink } from "../components/SourceLink";
import { SimpleSelect } from "../components/UnitSelect";
import { backLinkStyles, Card, cx, FlagBadge, linkCardStyles, PageTitle } from "../components/ui";
import { displayUnitFor, formatDate, formatYears, showMeasurement, showRange, showValue, valueUnit } from "../format";
import { useDisplayUnits, useProfile, useResults } from "../hooks";
import { BIOMARKER_MAP, fullName, MARKER_GROUP_MAP, MARKER_GROUPS, NUTRIENTS, shortName } from "../knowledge";
import { href } from "../router";
import { NotFound } from "./NotFound";

/** Markers read together: the list, or one group. */
export function MarkerGroupPage({ id }: { id?: string }) {
  if (!id) return <GroupList />;
  const g = MARKER_GROUP_MAP.get(id);
  return g ? <Group g={g} /> : <NotFound />;
}

function GroupList() {
  const all = useResults();
  const measured = useMemo(() => new Set((all ?? []).map((m) => m.biomarkerId)), [all]);
  return (
    <>
      <PageTitle sub="One part of the body changes another, so a result often means more next to the results it moves with. Each group shows your results from the same blood test side by side, how the parts work together, and the patterns doctors read across them.">
        Read together
      </PageTitle>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MARKER_GROUPS.map((g) => {
          const n = g.markers.filter((m) => measured.has(m)).length;
          return (
            <li key={g.id}>
              <a href={href({ name: "groups", id: g.id })} className={cx(linkCardStyles, "flex h-full flex-col gap-1 p-4")}>
                <span className="font-medium text-ink">{g.name}</span>
                <span className="text-sm text-ink-2">{g.markers.map((m) => shortName(BIOMARKER_MAP.get(m)!)).join(" · ")}</span>
                <span className="mt-auto pt-2 text-sm text-ink-2">{n === 0 ? "None measured yet" : `${n} of ${g.markers.length} measured`}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** A result's value and flag, as the marker page shows it. */
function flagOf(def: BiomarkerDef, m: Measurement, profile: Profile) {
  return flagValue(m.value, resolveRange(def, m, profile), def.criticalRange, m.qualifier);
}

/** For body markers (waist, blood pressure): the nearest reading on or up to 30 days before the test. */
function bodyNear(series: readonly Measurement[], date: string): Measurement | undefined {
  const from = new Date(Date.parse(date) - 30 * 86_400_000).toISOString().slice(0, 10);
  return series.filter((m) => m.date <= date && m.date >= from).at(-1);
}

function Group({ g }: { g: MarkerGroupDef }) {
  const all = useResults();
  const profile = useProfile();
  const units = useDisplayUnits();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const data = useMemo(() => {
    if (!all) return undefined;
    const series = new Map<string, Measurement[]>();
    for (const m of [...all].sort((a, b) => a.date.localeCompare(b.date))) {
      if (!g.markers.includes(m.biomarkerId)) continue;
      series.set(m.biomarkerId, [...(series.get(m.biomarkerId) ?? []), m]);
    }
    const blood = g.markers.filter((id) => BIOMARKER_MAP.get(id)?.category !== "Body");
    const testDates = [...new Set(all.filter((m) => blood.includes(m.biomarkerId)).map((m) => m.date))].sort().reverse();
    const days = resultsByDate(all);
    return { series, testDates, days };
  }, [all, g]);

  if (!data) return <p className="text-ink-2">Loading…</p>;
  const date = picked && data.testDates.includes(picked) ? picked : data.testDates[0];
  const day = date ? data.days.get(date) : undefined;
  const calcs = g.calculations as CalcId[];

  const rows: GroupRow[] = g.markers.map((id) => {
    const def = BIOMARKER_MAP.get(id)!;
    const unit = displayUnitFor(def, units[id]);
    const ms = data.series.get(id) ?? [];
    const latest = ms.at(-1);
    return {
      key: id,
      label: shortName(def),
      unit: valueUnit(def, unit),
      href: href({ name: "marker", id }),
      range: latest ? toUnit(def, resolveRange(def, latest, profile), unit) : undefined,
      points: ms.map((m) => ({
        date: m.date,
        value: fromCanonical(def, m.value, unit),
        text: `${showMeasurement(def, m, unit)} ${valueUnit(def, unit)}`.trim(),
        out: isOutOfRange(flagOf(def, m, profile)),
        calculated: isCalculated(m),
      })),
    };
  });
  // Calculations that aren't already a marker row (eGFR is: the eGFR row includes the app's calculation).
  for (const c of calcs) {
    const def = CALCS[c];
    if (def.equals === "egfr") continue;
    const labDates = new Set((def.equals ? (data.series.get(def.equals) ?? []) : []).map((m) => m.date));
    const hist = calcHistory(c, all ?? [], profile).filter((r) => !labDates.has(r.date));
    if (hist.length === 0) continue;
    rows.push({
      key: c,
      label: def.short,
      unit: def.unit,
      points: hist.map((r) => ({ date: r.date, value: r.value, text: `${calcDisplay(c, r.value)} ${def.unit}`.trim(), calculated: true })),
    });
  }
  const anyResults = rows.some((r) => r.points.length > 0);
  const related = NUTRIENTS.filter((n) => n.status.biomarkerIds.some((id) => g.markers.includes(id)));

  return (
    <>
      <a href={href({ name: "groups" })} className={backLinkStyles}>
        <span aria-hidden="true" className="text-xl leading-none">
          ←
        </span>{" "}
        Read together
      </a>
      <PageTitle sub={g.summary}>{g.name}</PageTitle>
      <div className="flex flex-col gap-5">
        <Card className="flex flex-col gap-4">
          <div>
            <h2 className="font-serif text-2xl font-normal">Your results from one blood test</h2>
            <p className="text-ink-2">Side by side, from the same day, so they can be read together.</p>
          </div>
          {!date ? (
            <p className="text-ink-2">No results from this group yet.</p>
          ) : (
            <>
              {data.testDates.length > 1 && (
                <SimpleSelect
                  label="Blood test"
                  value={date}
                  onChange={setPicked}
                  options={data.testDates.map((d) => {
                    const n = g.markers.filter((id) => data.days.get(d)?.has(id)).length;
                    return { value: d, label: `${formatDate(d)} (${n} of ${g.markers.length})` };
                  })}
                />
              )}
              <ul className="divide-y divide-line border-y border-line">
                {g.markers.map((id) => {
                  const def = BIOMARKER_MAP.get(id)!;
                  const unit = displayUnitFor(def, units[id]);
                  const isBody = def.category === "Body";
                  const m = isBody ? bodyNear(data.series.get(id) ?? [], date) : day?.get(id);
                  const last = data.series.get(id)?.at(-1);
                  const flag = m ? flagOf(def, m, profile) : undefined;
                  const range = m ? showRange(def, resolveRange(def, m, profile), unit) : undefined;
                  return (
                    <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                      <div className="min-w-0">
                        <a href={href({ name: "marker", id })} className="text-ink underline-offset-2 hover:underline">
                          {fullName(def)}
                        </a>
                        <p className="text-sm text-ink-2">
                          {m
                            ? [
                                range && `Range ${range}`,
                                isBody && m.date !== date && `measured ${formatDate(m.date)}`,
                                isCalculated(m) && "calculated by the app",
                              ]
                                .filter(Boolean)
                                .join(" · ") || " "
                            : last
                              ? `Not on this test. Last: ${showMeasurement(def, last, unit)} ${valueUnit(def, unit)} on ${formatDate(last.date)}`
                              : "No results yet"}
                        </p>
                      </div>
                      {m && (
                        <div className="flex items-center gap-2">
                          <span className="font-medium whitespace-nowrap tabular-nums">
                            {showMeasurement(def, m, unit)} <span className="font-normal text-ink-2">{valueUnit(def, unit)}</span>
                          </span>
                          {flag && flag !== "unknown" && <FlagBadge flag={flag} />}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {calcs.length > 0 && day && <Calculations calcs={calcs} date={date} day={day} profile={profile} />}
              <p className="text-sm text-ink-2">
                The app shows these side by side and never decides what they mean for you. The patterns below are general knowledge; a doctor reads them with
                your history, symptoms and medicines.
              </p>
            </>
          )}
        </Card>

        {anyResults && (
          <Card className="flex flex-col gap-3">
            <div>
              <h2 className="font-serif text-2xl font-normal">Over time</h2>
              <p className="text-ink-2">
                Each result on its own scale, with its range shaded, on one shared timeline. Red dots are outside the range; hollow dots were calculated by the
                app.
              </p>
            </div>
            <GroupChart rows={rows.filter((r) => r.points.length > 0)} label={`${g.name} over time`} />
            {rows.some((r) => r.points.length === 0) && (
              <p className="text-sm text-ink-2">
                No results yet:{" "}
                {rows
                  .filter((r) => r.points.length === 0)
                  .map((r) => r.label)
                  .join(", ")}
                .
              </p>
            )}
          </Card>
        )}

        <Card className="flex flex-col gap-3">
          <h2 className="font-serif text-2xl font-normal">How they work together</h2>
          <ol className="flex flex-col gap-3">
            {g.howTheyWork.map((s, i) => (
              <li key={s.label} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3">
                <span className="flex size-8 items-center justify-center rounded-full bg-accent font-medium text-accent-ink" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <p className="font-medium">{s.label}</p>
                  <p className="text-ink-2">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="flex flex-col gap-3">
          <div>
            <h2 className="font-serif text-2xl font-normal">Patterns doctors read</h2>
            <p className="text-ink-2">What some combinations are generally known to mean. They describe results in general, not yours.</p>
          </div>
          <ul className="flex flex-col divide-y divide-line">
            {g.patterns.map((p) => (
              <li key={p.pattern} className="flex flex-col gap-1 py-3">
                <p className="font-medium">{p.pattern}</p>
                <p className="text-ink-2">{p.meaning}</p>
                <More summary={`${p.sources.length === 1 ? "Source" : "Sources"}`}>
                  <ul className="flex flex-col gap-1 pt-1 text-sm">
                    {p.sources.map((s) => (
                      <li key={s.pmid ?? s.doi}>
                        <SourceLink source={s} />
                      </li>
                    ))}
                  </ul>
                </More>
              </li>
            ))}
          </ul>
        </Card>

        {calcs.length > 0 && (
          <Card className="flex flex-col gap-4">
            <h2 className="font-serif text-2xl font-normal">Calculations</h2>
            {calcs.map((c) => (
              <div key={c} className="flex flex-col gap-1">
                <p className="font-medium">{CALCS[c].name}</p>
                <p className="text-ink-2">{CALCS[c].about}</p>
                <p className="text-sm text-ink-2">
                  <span className="font-medium text-ink">Formula: </span>
                  {CALCS[c].formula}.
                </p>
                <ul className="text-sm">
                  {CALCS[c].sources.map((s) => (
                    <li key={s.pmid ?? s.doi}>
                      <SourceLink source={s} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Card>
        )}

        {(g.otherTests?.length ?? 0) > 0 && (
          <Card className="flex flex-col gap-2">
            <h2 className="font-serif text-2xl font-normal">Also read with these</h2>
            <p className="text-ink-2">Tests doctors often add, which the app doesn't track yet.</p>
            <dl className="flex flex-col gap-2">
              {g.otherTests!.map((o) => (
                <div key={o.name}>
                  <dt className="font-medium">{o.name}</dt>
                  <dd className="text-ink-2">{o.why}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        <Card className="flex flex-col gap-2">
          <h2 className="font-serif text-2xl font-normal">What this can't tell</h2>
          <ul className="list-disc pl-5 text-ink-2">
            {g.cautions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {related.length > 0 && (
            <p className="text-ink-2">
              Research on nutrients behind these results:{" "}
              {related.map((n, i) => (
                <span key={n.id}>
                  {i > 0 && ", "}
                  <a href={href({ name: "nutrient", id: n.id })} className="text-accent underline-offset-2 hover:underline">
                    {n.name}
                  </a>
                </span>
              ))}
              .
            </p>
          )}
          <More summary="Sources">
            <ul className="flex flex-col gap-1 pt-1 text-sm">
              {g.sources.map((s) => (
                <li key={s.pmid ?? s.doi}>
                  <SourceLink source={s} />
                </li>
              ))}
            </ul>
          </More>
          <p className="text-sm text-ink-2">Written from the cited sources and checked against Europe PMC; not yet reviewed by a clinician.</p>
        </Card>
      </div>
    </>
  );
}

function toUnit(def: BiomarkerDef, r: { low?: number; high?: number; comparisonOnly?: boolean } | undefined, unit: string) {
  if (!r || r.comparisonOnly) return undefined;
  const conv = (v: number | undefined) => (v === undefined ? undefined : fromCanonical(def, v, unit));
  return { low: conv(r.low), high: conv(r.high) };
}

/** The group's calculations for one blood test, with the numbers they used, or what they still need. */
function Calculations({ calcs, date, day, profile }: { calcs: CalcId[]; date: string; day: ReadonlyMap<string, Measurement>; profile: Profile }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-sunken p-3">
      <h3 className="font-medium">Worked out by the app from this test</h3>
      <ul className="flex flex-col gap-3">
        {calcs.map((c) => {
          const def = CALCS[c];
          const r = calculate(c, date, day, profile);
          const printed = def.equals ? day.get(def.equals) : undefined;
          // Only a value the lab printed counts here, never the app's own value for that test.
          const lab = printed && !isCalculated(printed) ? printed : undefined;
          const marker = def.equals && def.flagged && r.ok ? BIOMARKER_MAP.get(def.equals) : undefined;
          // Judged as shown (rounded like the lab would print it), the same as in the results lists.
          const flag =
            marker && r.ok
              ? flagValue(Number(calcDisplay(c, r.result.value)), resolveRange(marker, { date, source: "calculated" }, profile), marker.criticalRange)
              : undefined;
          return (
            <li key={c} className="flex flex-col gap-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{def.name}</span>
                {r.ok ? (
                  <span className="flex items-center gap-2">
                    <span className="font-medium tabular-nums">
                      {calcDisplay(c, r.result.value)} <span className="font-normal text-ink-2">{def.unit}</span>
                    </span>
                    {flag && flag !== "unknown" && <FlagBadge flag={flag} />}
                  </span>
                ) : (
                  <span className="text-sm text-ink-2">Needs {r.missing.join(", ")}</span>
                )}
              </div>
              {r.ok && (
                <p className="text-sm text-ink-2">
                  From{" "}
                  {r.result.inputs
                    .map((i) => {
                      const d = BIOMARKER_MAP.get(i.biomarkerId)!;
                      return `${shortName(d)} ${showValue(d, i.value, d.canonicalUnit)} ${d.canonicalUnit}`;
                    })
                    .join(", ")}
                  {r.result.age !== undefined && `, age ${formatYears(r.result.age)}`}
                  {r.result.sex && `, ${r.result.sex === "f" ? "woman" : "man"}`}.
                  {lab &&
                    ` The lab printed ${showMeasurement(BIOMARKER_MAP.get(def.equals!)!, lab, BIOMARKER_MAP.get(def.equals!)!.canonicalUnit)}; the lab's value is the one in your results.`}
                  {r.result.notes.length > 0 && ` ${r.result.notes.join(" ")}`}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-ink-2">
        Never saved: worked out again whenever the results change. eGFR, non-HDL and (for men) free testosterone are checked against their markers' ranges;
        HOMA-IR is a number to follow over time.
      </p>
    </div>
  );
}
