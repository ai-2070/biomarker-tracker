import { type ChangedBy, markerConnections } from "@bt/shared/core/connections";
import type { BiomarkerDef } from "@bt/shared/core/types";
import type { ReactNode } from "react";
import { BIOMARKER_MAP, EVIDENCE, LIFESTYLE, MARKER_GROUPS, NUTRIENTS, shortName, WHOLE_FOODS } from "../knowledge";
import { href } from "../router";
import { jump } from "./glance";
import { Card, cx } from "./ui";

const chip = "inline-flex min-h-9 items-center rounded-full border px-3 py-1 text-sm no-underline";

/** The links of one marker in one picture: what can change it → the marker → what it's read with and feeds into. */
export function ConnectionsMap({ def, levers }: { def: BiomarkerDef; levers: boolean }) {
  const c = markerConnections(def.id, { evidence: EVIDENCE, nutrients: NUTRIENTS, foods: WHOLE_FOODS, lifestyle: LIFESTYLE, groups: MARKER_GROUPS });
  const evidence = c.changedBy.filter((x) => x.kind === "evidence");
  const others = c.changedBy.filter((x) => x.kind !== "evidence");
  const left = evidence.length + others.length > 0;
  const right = c.readWith.length + c.feedsInto.length > 0;
  if (!left && !right && c.measures.length === 0) return null;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-2xl font-normal">How it connects</h2>
        <p className="text-ink-2">
          What research or the app's formulas link to {shortName(def)}. These are general links, not what happened in you: your own results show that.
        </p>
      </div>
      <div className="grid items-center gap-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(10rem,14rem)_auto_minmax(0,1fr)]">
        <Column title="What can change it" empty="Nothing in the app's research yet.">
          {evidence.length > 0 && (
            <Row label="Graded options from research">
              {evidence.slice(0, 4).map((x) => (
                <span key={x.id} className={cx(chip, "border-line text-ink")} title={x.detail}>
                  {x.label}
                </span>
              ))}
              {levers && (
                <button type="button" onClick={(e) => jump(e, "levers")} className={cx(chip, "border-transparent text-accent hover:underline")}>
                  {evidence.length > 4 ? `All ${evidence.length}, with grades` : "With grades"} ↓
                </button>
              )}
            </Row>
          )}
          {(["food", "lifestyle", "test-skew", "calculated-from"] as const).map((kind) => {
            const xs = others.filter((x) => x.kind === kind);
            return xs.length > 0 ? (
              <Row key={kind} label={KIND_LABEL[kind]}>
                {xs.map((x) => (
                  <ChangedByChip key={x.id} x={x} />
                ))}
              </Row>
            ) : null;
          })}
        </Column>

        <Arrow />
        <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-accent/50 bg-accent-soft px-4 py-4 text-center">
          <span className="font-serif text-xl">{shortName(def)}</span>
          {c.measures.some((n) => n.name.toLowerCase() !== def.name.toLowerCase()) && (
            <span className="text-sm text-ink-2">
              Used when checking{" "}
              {c.measures.map((n, i) => (
                <span key={n.id}>
                  {i > 0 && ", "}
                  <a href={href({ name: "nutrient", id: n.id })} className="text-accent">
                    {n.name.charAt(0).toLowerCase() + n.name.slice(1)}
                  </a>
                </span>
              ))}
            </span>
          )}
        </div>
        <Arrow />

        <Column title="Read with, and used in" empty="Not part of a group or a calculation yet.">
          {c.readWith.length > 0 && (
            <Row label="Read together">
              {c.readWith.map((g) => (
                <a key={g.id} href={href({ name: "groups", id: g.id })} className={cx(chip, "border-line text-ink hover:bg-sunken")}>
                  {g.name}
                </a>
              ))}
            </Row>
          )}
          {c.feedsInto.length > 0 && (
            <Row label="Feeds into">
              {c.feedsInto.map((f) => {
                const group = f.kind === "calculation" ? MARKER_GROUPS.find((g) => g.calculations.includes(f.id)) : undefined;
                return (
                  <a
                    key={f.id}
                    href={group ? href({ name: "groups", id: group.id }) : href({ name: "phenoage" })}
                    className={cx(chip, "border-line text-ink hover:bg-sunken")}
                  >
                    {f.label}
                  </a>
                );
              })}
            </Row>
          )}
        </Column>
      </div>
    </Card>
  );
}

const KIND_LABEL: Record<Exclude<ChangedBy["kind"], "evidence">, string> = {
  food: "Foods studied for it",
  lifestyle: "Habits studied for it",
  "test-skew": "Can make the test read wrong",
  "calculated-from": "Worked out from",
};

function ChangedByChip({ x }: { x: ChangedBy }) {
  const to =
    x.kind === "food"
      ? href({ name: "wholefood", id: x.id })
      : x.kind === "lifestyle"
        ? href({ name: "lifestyle-item", id: x.id })
        : x.kind === "test-skew"
          ? href({ name: "nutrient", id: x.id })
          : href({ name: "marker", id: x.id });
  const label = x.kind === "calculated-from" ? shortName(BIOMARKER_MAP.get(x.id)!) : x.label;
  return (
    <a
      href={to}
      title={x.detail}
      className={cx(chip, x.kind === "test-skew" ? "border-warn/50 bg-warn-soft text-ink" : "border-line text-ink hover:bg-sunken")}
    >
      {label}
    </a>
  );
}

function Column({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  const list = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h3 className="text-sm font-medium text-ink-2">{title}</h3>
      {list.length ? children : <p className="text-sm text-ink-2">{empty}</p>}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-ink-2">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** A plain arrow between the columns: across on wide screens, down on phones. */
function Arrow() {
  return (
    <span aria-hidden="true" className="justify-self-center text-2xl text-ink-2">
      <span className="lg:hidden">↓</span>
      <span className="max-lg:hidden">→</span>
    </span>
  );
}
