import { betweenTests, type TestTogether, testTogether } from "@bt/shared/core/betweenTests";
import { buildTestSummary, type SummaryCaution, type SummaryResult } from "@bt/shared/core/testSummary";
import type { Measurement, ProtocolEntry } from "@bt/shared/core/types";
import { type ReactNode, useMemo, useState } from "react";
import { askBrain } from "../brain/store";
import { CriticalBanner } from "../components/CriticalBanner";
import { cardStyles } from "../components/dashboard/widgets";
import { More } from "../components/disclosure";
import { SourceLink } from "../components/SourceLink";
import { SummaryTabs } from "../components/SummaryTabs";
import { SimpleSelect } from "../components/UnitSelect";
import { Button, cx, FlagBadge, LinkButton } from "../components/ui";
import { displayUnitFor, formatDate, showMeasurement, showRange, showValue, valueUnit } from "../format";
import { useCheckIns, useDisplayUnits, useProfile, useProtocols, useResults } from "../hooks";
import { BIOMARKER_MAP, CATEGORY_ORDER, fullName, MARKER_GROUPS, NUTRIENTS, nameInSentence, PRETEST } from "../knowledge";
import { href, navigate } from "../router";

const CATEGORY_TITLE: Record<string, string> = { Urine: "Urine tests", Aging: "Aging (DunedinPACE)" };

/**
 * One blood test explained: what was outside its range and what that usually means, what changed since
 * the previous result, what can skew a reading, and questions to take to a doctor. Explains, never diagnoses.
 */
export function TestSummaryPage({ date }: { date?: string }) {
  const all = useResults();
  const protocols = useProtocols();
  const checkIns = useCheckIns();
  const profile = useProfile();
  const units = useDisplayUnits();
  const s = useMemo(
    () =>
      all && protocols
        ? buildTestSummary({
            measurements: all,
            defs: BIOMARKER_MAP,
            profile,
            protocols,
            nutrients: NUTRIENTS,
            categoryOrder: CATEGORY_ORDER,
            formatDate,
            ...(date ? { date } : {}),
            ...(PRETEST ? { pretest: PRETEST } : {}),
            ...(checkIns ? { checkIns } : {}),
          })
        : undefined,
    [all, protocols, profile, date, checkIns],
  );

  if (!all || !protocols) return <p className="text-ink-2">Loading…</p>;
  if (!s) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="font-serif text-4xl font-normal tracking-tight">Test summary</h1>
        <p className="text-ink-2">There are no blood tests yet. Add one and its summary appears here.</p>
        <LinkButton href={href({ name: "import" })} className="self-start">
          Import a lab report
        </LinkButton>
      </div>
    );
  }

  const unitOf = (id: string) => displayUnitFor(BIOMARKER_MAP.get(id)!, units[id]);
  const flaggedCount = s.critical.length + s.outOfRange.reduce((n, g) => n + g.items.length, 0);
  const isLatest = s.date === s.dates[0];
  const prev = s.dates[s.dates.indexOf(s.date) + 1];
  const together = testTogether({ date: s.date, measurements: all, groups: MARKER_GROUPS, defs: BIOMARKER_MAP, profile });

  return (
    <div className="flex flex-col gap-6">
      <CriticalBanner items={s.critical.map((r) => ({ def: BIOMARKER_MAP.get(r.id)!, measurement: r.measurement, low: r.flag === "critical-low" }))} />
      <SummaryTabs current="test" />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl">
          <h1 className="font-serif text-4xl font-normal tracking-tight text-balance sm:text-5xl">Test summary</h1>
          <p className="mt-1 text-ink-2">
            {isLatest ? "Your latest blood test" : "Blood test"}, {formatDate(s.date)}: {s.results} {s.results === 1 ? "result" : "results"}, {s.inRange} in
            range, {flaggedCount} outside {flaggedCount === 1 ? "its" : "their"} range{s.notAssessed.length ? `, ${s.notAssessed.length} without a range` : ""}.
          </p>
        </div>
        {s.dates.length > 1 && (
          <SimpleSelect
            label="Blood test"
            compact
            value={s.date}
            options={s.dates.map((d, i) => ({ value: d, label: `${formatDate(d)}${i === 0 ? " (latest)" : ""}` }))}
            onChange={(d) => navigate({ name: "test-summary", ...(d === s.dates[0] ? {} : { date: d }) })}
          />
        )}
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {s.critical.length > 0 && (
            <Section title="Far outside the range">
              <p className="text-ink-2">Contact a doctor about these first. The rest of this summary can wait.</p>
              <ul className="flex flex-col gap-3">
                {s.critical.map((r) => (
                  <ResultCard key={r.id} r={r} unit={unitOf(r.id)} />
                ))}
              </ul>
            </Section>
          )}

          {s.outOfRange.length > 0 ? (
            <Section title="Outside the range">
              <p className="text-ink-2">
                What each result usually means, from the app's sources. It doesn't tell what is behind your result; a doctor who knows you can.
              </p>
              {s.outOfRange.map((g) => (
                <div key={g.category} className="flex flex-col gap-3">
                  <h3 className="text-sm font-semibold tracking-wide text-ink-2 uppercase">{CATEGORY_TITLE[g.category] ?? g.category}</h3>
                  <ul className="flex flex-col gap-3">
                    {g.items.map((r) => (
                      <ResultCard key={r.id} r={r} unit={unitOf(r.id)} />
                    ))}
                  </ul>
                </div>
              ))}
            </Section>
          ) : (
            s.critical.length === 0 && (
              <Section title="Outside the range">
                <p>Every result with a range was inside it.</p>
              </Section>
            )
          )}

          {s.backInRange.length > 0 && (
            <Section title="Back in range">
              <p className="text-ink-2">Outside the range on the test before, inside it on this one.</p>
              <ul className="flex flex-col divide-y divide-line">
                {s.backInRange.map((r) => {
                  const def = BIOMARKER_MAP.get(r.id)!;
                  const unit = unitOf(r.id);
                  return (
                    <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                      <a href={href({ name: "marker", id: r.id })} className="font-medium">
                        {def.name}
                      </a>
                      <span className="text-ink-2">
                        {showValue(def, r.previous!.value, unit)} on {formatDate(r.previous!.date)} →{" "}
                        <span className="text-ink">
                          {showMeasurement(def, r.measurement, unit)} {valueUnit(def, unit)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          {prev && <SinceBefore from={prev} to={s.date} all={all} protocols={protocols} />}

          {together.length > 0 && <TestTogetherSection items={together} />}

          {s.notAssessed.length > 0 && (
            <Section title="Without a range">
              <p className="text-ink-2">
                No range was saved for these and the app has no typical one, so they aren't judged. That doesn't mean they're normal.
              </p>
              <p>
                {s.notAssessed.map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && ", "}
                    <a href={href({ name: "marker", id: r.id })}>{BIOMARKER_MAP.get(r.id)!.name}</a>
                  </span>
                ))}
              </p>
            </Section>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          {s.cautions.length > 0 && <Cautions cautions={s.cautions} />}
          <Questions questions={s.questions} />
          {s.critical.length === 0 && (
            <div className={cx(cardStyles, "flex flex-col gap-2")}>
              <h2 className="font-serif text-xl font-normal">Ask Brain</h2>
              <p className="text-sm text-ink-2">Brain gets this same summary and explains it in conversation. It doesn't diagnose or suggest medicines.</p>
              <Button
                variant="secondary"
                className="self-start"
                onClick={() =>
                  askBrain(
                    `Explain the summary of my blood test on ${s.date}: what was outside the range, what those results usually mean and how they relate, what changed since before, and what I could ask my doctor.`,
                  )
                }
              >
                Explain this test
              </Button>
            </div>
          )}
          <div className={cx(cardStyles, "flex flex-col gap-2 text-sm text-ink-2")}>
            <h2 className="font-serif text-xl font-normal text-ink">What this can't tell</h2>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {s.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <a href={href({ name: "data", tab: "data" })}>Make a doctor-ready report</a>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={cx(cardStyles, "flex flex-col gap-3")} aria-label={title}>
      <h2 className="font-serif text-2xl font-normal">{title}</h2>
      {children}
    </section>
  );
}

const UNKNOWN_VARIATION = "Normal test-to-test variation for this marker isn't known, so a small change may be noise.";

function changeText(r: SummaryResult): string | undefined {
  switch (r.change) {
    case "new":
      return "Inside the range or not judged on the test before.";
    case "about the same":
      return r.beyondNormalVariation === false ? "About the same as before: the change is within normal test-to-test variation." : "About the same as before.";
    case "closer":
      return r.beyondNormalVariation
        ? "Closer to the range than before, by more than normal test-to-test variation."
        : r.beyondNormalVariation === undefined
          ? `Closer to the range than before. ${UNKNOWN_VARIATION}`
          : "Closer to the range than before.";
    case "further":
      return r.beyondNormalVariation
        ? "Further from the range than before, by more than normal test-to-test variation."
        : r.beyondNormalVariation === undefined
          ? `Further from the range than before. ${UNKNOWN_VARIATION}`
          : "Further from the range than before.";
    default:
      return r.previous ? undefined : "The first result for this marker.";
  }
}

function ResultCard({ r, unit }: { r: SummaryResult; unit: string }) {
  const def = BIOMARKER_MAP.get(r.id)!;
  const range = showRange(def, r.range, unit);
  const change = changeText(r);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href={href({ name: "marker", id: r.id })} className="font-medium">
          {fullName(def)}
        </a>
        <FlagBadge flag={r.flag} />
      </div>
      <p className="text-lg">
        {showMeasurement(def, r.measurement, unit)} {valueUnit(def, unit)}
        {range && (
          <span className="text-sm text-ink-2">
            {" "}
            · range {range}
            {r.range?.source === "default" ? " (typical adult range)" : ""}
          </span>
        )}
      </p>
      {r.meaning && <p>{r.meaning}</p>}
      {r.commonCauses.length > 0 && (
        <More summary={<>Common reasons for a {r.flag.endsWith("high") ? "high" : "low"} result</>} className="text-sm">
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">
            {r.commonCauses.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </More>
      )}
      {(r.previous || change) && (
        <p className="text-sm text-ink-2">
          {r.previous && (
            <>
              Before: {showValue(def, r.previous.value, unit)} {valueUnit(def, unit)} on {formatDate(r.previous.date)}.{" "}
            </>
          )}
          {change}
          {r.streak >= 2 && (
            <>
              {" "}
              Outside the range on {r.streak} tests in a row, since {formatDate(r.streakFrom)}.
            </>
          )}
        </p>
      )}
    </li>
  );
}

function Cautions({ cautions }: { cautions: SummaryCaution[] }) {
  return (
    <div className={cx(cardStyles, "flex flex-col gap-2")}>
      <h2 className="font-serif text-xl font-normal">Worth knowing</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {cautions.map((c) => (
          <li key={c.kind + (c.nutrientId ?? c.noteId ?? "")} className="border-l-2 border-warn pl-3">
            {c.habit && <span className="font-medium">From your habit "{c.habit}": </span>}
            {c.fact && <span className="font-medium">{c.fact} </span>}
            {c.text}
            {c.sources && (
              <span className="mt-1 block text-xs text-ink-2">
                Sources:{" "}
                {c.sources.map((x, i) => (
                  <span key={x.pmid ?? x.doi}>
                    {i > 0 && "; "}
                    <SourceLink source={x} />
                  </span>
                ))}
              </span>
            )}
            {c.nutrientId && (
              <>
                {" "}
                <a href={href({ name: "nutrient", id: c.nutrientId })}>Evidence</a>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Questions({ questions }: { questions: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={cx(cardStyles, "flex flex-col gap-2")}>
      <h2 className="font-serif text-xl font-normal">Questions for your doctor</h2>
      <p className="text-sm text-ink-2">Written from your results. Change them as you like.</p>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
        {questions.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ol>
      <Button
        variant="quiet"
        className="self-start"
        onClick={() => {
          void navigator.clipboard?.writeText(questions.map((q, i) => `${i + 1}. ${q}`).join("\n")).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {copied ? "Copied" : "Copy the questions"}
      </Button>
    </div>
  );
}

const BODY_LABEL: Record<string, string> = {
  sleep_duration: "Sleep a night",
  steps: "Steps a day",
  active_minutes: "Active minutes a day",
  resting_hr: "Resting heart rate",
  hrv_resting: "Resting HRV",
  bp_systolic: "Systolic blood pressure",
  bp_diastolic: "Diastolic blood pressure",
};

/**
 * What else changed between the test before and this one: habits, sleep, activity, body measurements,
 * the lab and the fasting state. Side by side, never as a cause.
 */
function SinceBefore({ from, to, all, protocols }: { from: string; to: string; all: Measurement[]; protocols: ProtocolEntry[] }) {
  const units = useDisplayUnits();
  const b = betweenTests({ from, to, measurements: all, protocols, isBlood: (id) => BIOMARKER_MAP.get(id)?.category !== "Body" });
  const nothing = !b.labs && b.fasting.length === 0 && b.started.length === 0 && b.stopped.length === 0 && b.body.length === 0;
  const show = (id: string, v: number) => {
    const def = BIOMARKER_MAP.get(id)!;
    const unit = displayUnitFor(def, units[id]);
    return `${showValue(def, v, unit)} ${valueUnit(def, unit)}`.trim();
  };
  return (
    <Section title={`Since the test before, ${formatDate(from)}`}>
      {nothing ? (
        <p className="text-ink-2">Nothing else the app has recorded changed between the two tests.</p>
      ) : (
        <>
          <p className="text-ink-2">
            What else changed in the same period. None of it shows what changed your results: a result can also move with the lab, the time of day or ordinary
            variation.
          </p>
          <ul className="flex flex-col gap-2">
            {b.labs && (
              <li>
                <span className="font-medium">A different lab:</span> {b.labs[0]} before, {b.labs[1]} this time. Labs use different methods and ranges, so part
                of a change can come from that alone.
              </li>
            )}
            {b.fasting.length > 0 && (
              <li>
                <span className="font-medium">Fasting recorded differently:</span>{" "}
                {b.fasting.map((x) => `${BIOMARKER_MAP.get(x.id)!.name} (${fastWord(x.before)} before, ${fastWord(x.after)} this time)`).join("; ")}.
              </li>
            )}
            {b.started.map((p) => (
              <li key={`s-${p.id}`}>
                <span className="font-medium">Started:</span> {p.label}, {formatDate(p.start)}
              </li>
            ))}
            {b.stopped.map((p) => (
              <li key={`e-${p.id}`}>
                <span className="font-medium">Stopped:</span> {p.label}, {formatDate(p.end!)}
              </li>
            ))}
          </ul>
          {b.body.length > 0 && (
            <table className="w-full text-sm">
              <caption className="sr-only">Body and device measurements before each test</caption>
              <thead>
                <tr className="text-left text-ink-2">
                  <th className="py-1 font-normal">In the 30 days before each test</th>
                  <th className="py-1 text-right font-normal">{formatDate(from)}</th>
                  <th className="py-1 text-right font-normal">{formatDate(to)}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {b.body.map((x) => (
                  <tr key={x.id}>
                    <th scope="row" className="py-1.5 text-left font-normal">
                      <a href={href({ name: "marker", id: x.id })}>
                        {x.kind === "average" ? `${BODY_LABEL[x.id]}, average` : `${BIOMARKER_MAP.get(x.id)!.name}, latest`}
                      </a>
                    </th>
                    <td className="py-1.5 text-right tabular-nums">{show(x.id, x.before)}</td>
                    <td className="py-1.5 text-right tabular-nums">{show(x.id, x.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Section>
  );
}

const fastWord = (f: boolean | undefined) => (f === true ? "fasting" : f === false ? "not fasting" : "not recorded");

/** The other markers of a group to read with a result outside its range, missing from this test. */
function TestTogetherSection({ items }: { items: TestTogether[] }) {
  const name = (id: string) => BIOMARKER_MAP.get(id)!.name;
  return (
    <Section title="Read together next time">
      <p className="text-ink-2">
        Results outside the range are easier to read with the ones they move with. These weren't in this test; a doctor may add them to the next one.
      </p>
      <ul className="flex flex-col gap-2">
        {items.map((t) => (
          <li key={t.group.id}>
            <span className="font-medium">{t.markers.map(name).join(", ")}</span>: from{" "}
            <a href={href({ name: "groups", id: t.group.id })}>{t.group.name.charAt(0).toLowerCase() + t.group.name.slice(1)}</a>, this test had no{" "}
            {listWords(t.missing.map((id) => nameInSentence(BIOMARKER_MAP.get(id)!)))}.
            {t.otherTests.length > 0 && (
              <span className="text-ink-2"> Doctors also use {listWords(t.otherTests.map(lowerFirst))}, which the app doesn't track.</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** "Remnant cholesterol" → "remnant cholesterol", but "LDL" and "TIBC" keep their capitals. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const listWords = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`);
