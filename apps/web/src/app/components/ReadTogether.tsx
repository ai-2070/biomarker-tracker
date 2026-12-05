import { PHENOAGE_STEPS, phenoAgeChange } from "@bt/shared/core/ageParts";
import { CALC_IDS, CALCS, type CalcId, calcDisplay, calculate, resultsByDate } from "@bt/shared/core/markerCalcs";
import { groupsWith } from "@bt/shared/core/markerGroups";
import { PHENOAGE_MARKERS } from "@bt/shared/core/phenoage";
import { summarizePhenoAge } from "@bt/shared/core/phenoageDraws";
import { flagValue, isOutOfRange, resolveRange } from "@bt/shared/core/trends";
import type { Measurement, Profile } from "@bt/shared/core/types";
import { formatDate, showMeasurement } from "../format";
import { useProfile, useResults } from "../hooks";
import { BIOMARKER_MAP, MARKER_GROUPS, nameInSentence, shortName } from "../knowledge";
import { href } from "../router";
import { signedYears } from "./AgeParts";
import { Card } from "./ui";

/**
 * Connections from one marker's page: the groups it is read with (with the other results from the same
 * blood test), the age estimates it feeds (with how much it moved PhenoAge last time), and the
 * calculations that use it. Everything here is computed by the app or comes from the group files.
 */
export function ReadTogether({ markerId }: { markerId: string }) {
  const all = useResults();
  const profile = useProfile();
  if (!all) return null;
  const groups = groupsWith(MARKER_GROUPS, markerId);
  const usedIn = usedInFor(markerId, all, profile);
  if (groups.length === 0 && usedIn.length === 0) return null;
  const own = all.filter((m) => m.biomarkerId === markerId).sort((a, b) => a.date.localeCompare(b.date));
  const latest = own.at(-1);
  const day = latest ? resultsByDate(all).get(latest.date) : undefined;
  return (
    <Card className="flex flex-col gap-4">
      {groups.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="font-serif text-2xl font-normal">Read together with</h2>
          <p className="text-ink-2">
            This result means more next to the ones it moves with.{latest && day ? ` From the same blood test (${formatDate(latest.date)}):` : ""}
          </p>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {groups.map((g) => (
              <li key={g.id} className="flex flex-col gap-1 py-2">
                <a href={href({ name: "groups", id: g.id })} className="font-medium text-ink underline-offset-2 hover:underline">
                  {g.name}
                </a>
                <p className="text-sm text-ink-2">
                  {g.markers
                    .filter((id) => id !== markerId)
                    .map((id) => {
                      const def = BIOMARKER_MAP.get(id)!;
                      const m = day?.get(id);
                      if (!m) return shortName(def);
                      const flag = flagValue(m.value, resolveRange(def, m, profile), def.criticalRange, m.qualifier);
                      return `${shortName(def)} ${showMeasurement(def, m, def.canonicalUnit)} ${def.canonicalUnit}${isOutOfRange(flag) ? ` (${flag.replace("critical-", "very ")})` : ""}`;
                    })
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {usedIn.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="font-serif text-2xl font-normal">Used in</h2>
          <ul className="flex flex-col gap-2">
            {usedIn.map((u) => (
              <li key={u.key}>
                <a href={u.href} className="font-medium text-ink underline-offset-2 hover:underline">
                  {u.label}
                </a>
                <p className="text-sm text-ink-2">{u.text}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

interface UsedIn {
  key: string;
  label: string;
  href: string;
  text: string;
}

function usedInFor(markerId: string, all: readonly Measurement[], profile: Profile): UsedIn[] {
  const out: UsedIn[] = [];
  if ((PHENOAGE_MARKERS as readonly string[]).includes(markerId)) {
    const step = PHENOAGE_STEPS.find((s) => s.input === markerId)!;
    const draws = summarizePhenoAge(all, profile.birthMonth).draws.filter((d) => d.status === "ok" && d.inputs);
    const stepText =
      markerId === "crp_hs"
        ? `A doubling of CRP moves it by ${signedYears(step.years)}.`
        : `A rise of ${step.step} ${step.unit} moves it by ${signedYears(step.years)}.`;
    let moved = "";
    if (draws.length >= 2) {
      const [a, b] = [draws.at(-2)!, draws.at(-1)!];
      const part = phenoAgeChange(a.inputs!, b.inputs!).parts.find((p) => p.input === markerId)!;
      moved = ` Between your tests on ${formatDate(a.date)} and ${formatDate(b.date)} it moved PhenoAge by ${signedYears(part.years)}.`;
    }
    out.push({
      key: "phenoage",
      label: "PhenoAge (biological age)",
      href: href({ name: "phenoage" }),
      text: `One of its 9 blood results. ${stepText}${moved}`,
    });
  }
  if (markerId === "bp_systolic" || markerId === "weight")
    out.push({
      key: "heart",
      label: "Heart age",
      href: href({ name: "phenoage" }),
      text: markerId === "weight" ? "Through BMI, with your height." : "Your average systolic pressure over the last 30 days.",
    });
  if (markerId === "vo2max")
    out.push({ key: "fitness", label: "Fitness age", href: href({ name: "phenoage" }), text: "Compared with healthy adults' averages by age." });
  const days = resultsByDate(all);
  for (const c of CALC_IDS as readonly CalcId[]) {
    const def = CALCS[c];
    if (!def.inputs.includes(markerId)) continue;
    const latest = [...days]
      .filter(([, d]) => def.inputs.every((k) => d.has(k)))
      .sort(([a], [b]) => a.localeCompare(b))
      .at(-1);
    const r = latest ? calculate(c, latest[0], latest[1], profile) : undefined;
    const group = MARKER_GROUPS.find((g) => g.calculations.includes(c));
    out.push({
      key: c,
      label: def.name,
      href: group ? href({ name: "groups", id: group.id }) : href({ name: "groups" }),
      text: r?.ok
        ? `${`${calcDisplay(c, r.result.value)} ${def.unit}`.trim()} from your test on ${formatDate(r.result.date)}, worked out by the app.`
        : r
          ? `Needs ${r.missing.join(", ")}.`
          : `Needs ${def.inputs.map((k) => nameInSentence(BIOMARKER_MAP.get(k)!)).join(" and ")} from the same blood test.`,
    });
  }
  return out;
}
