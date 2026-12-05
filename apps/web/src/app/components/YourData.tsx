import { dashboardMarker } from "@bt/shared/core/dashboard";
import { todayIso } from "@bt/shared/core/dates";
import { groupByBiomarker } from "@bt/shared/core/trends";
import type { BiomarkerDef } from "@bt/shared/core/types";
import { wholeFoodFor } from "@bt/shared/core/wholeFoods";
import { formatDate } from "../format";
import { useExperiments, useProfile, useProtocols, useResults } from "../hooks";
import { BIOMARKER_MAP, nameInSentence, shortName } from "../knowledge";
import { href } from "../router";
import { MarkerRow, MarkerTile } from "./dashboard/widgets";
import { Card } from "./ui";

/**
 * A knowledge page's link to the person: their own results for the markers the topic is about, and
 * their habit with this name if they have one (with what it watches). Shown next to the research,
 * never as evidence that the topic changed them.
 */
export function YourData({ topic, markerIds, what }: { topic: { name: string; otherNames: string[] }; markerIds: readonly string[]; what: "food" | "habit" }) {
  const all = useResults();
  const profile = useProfile();
  const protocols = useProtocols();
  const experiments = useExperiments();
  if (!all || !protocols || !experiments) return null;
  const byMarker = groupByBiomarker(all);
  const tiles = markerIds.flatMap((id) => {
    const def = BIOMARKER_MAP.get(id);
    const ms = byMarker.get(id);
    const m = def && ms ? dashboardMarker(def, ms, profile) : undefined;
    return m ? [m] : [];
  });
  const habits = protocols.filter((p) => wholeFoodFor(p.label, [topic]) || (p.plan?.items ?? []).some((i) => wholeFoodFor(i.label, [topic])));
  if (tiles.length === 0 && habits.length === 0) return null;
  const missing = markerIds.filter((id) => BIOMARKER_MAP.has(id) && !byMarker.has(id)).map((id) => BIOMARKER_MAP.get(id)!);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-serif text-2xl font-normal">Your data</h2>
      {habits.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {habits.map((p) => {
            const watch = experiments.find((e) => e.protocolId === p.id);
            return (
              <li key={p.id}>
                Your habit <span className="font-medium">{p.label}</span>
                {p.start > todayIso() ? `, starting ${formatDate(p.start)}` : `, since ${formatDate(p.start)}`}
                {p.end ? ` until ${formatDate(p.end)}` : ""}.{" "}
                {watch ? (
                  <a href={href({ name: "experiment", id: watch.id })} className="text-accent">
                    What changed
                  </a>
                ) : (
                  !p.end && (
                    <a href={href({ name: "habits" })} className="text-accent">
                      Choose a result to watch
                    </a>
                  )
                )}
              </li>
            );
          })}
        </ul>
      )}
      {tiles.length > 0 && (
        <>
          <p className="text-ink-2">
            Your results for what the research above measured. They change for many reasons, so a change after starting {what === "food" ? "eating it" : "it"}{" "}
            doesn't show that it was the cause.
          </p>
          {/* Phones: one line per marker, as on the dashboard; wider screens: tiles with the trend. */}
          <div className="-mx-4 flex flex-col divide-y divide-line border-y border-line sm:hidden">
            {tiles.slice(0, MAX_TILES).map((m) => (
              <MarkerRow key={m.def.id} m={m} />
            ))}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 max-sm:hidden">
            {tiles.slice(0, MAX_TILES).map((m) => (
              <MarkerTile key={m.def.id} m={m} />
            ))}
          </div>
        </>
      )}
      {tiles.length > MAX_TILES && (
        <p className="text-sm text-ink-2">
          Also:{" "}
          {tiles.slice(MAX_TILES).map((m, i) => (
            <span key={m.def.id}>
              {i > 0 && " · "}
              <a href={href({ name: "marker", id: m.def.id })} className="text-accent">
                {shortName(m.def)}
              </a>
            </span>
          ))}
        </p>
      )}
      {missing.length > 0 && tiles.length > 0 && <p className="text-sm text-ink-2">No results yet for {listOf(missing)}.</p>}
    </Card>
  );
}

/** Tiles shown before the rest become links: a topic can list a dozen markers. */
const MAX_TILES = 6;

const listOf = (defs: BiomarkerDef[]) => {
  const names = defs.map(nameInSentence);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};
