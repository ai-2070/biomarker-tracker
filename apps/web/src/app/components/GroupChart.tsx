import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { formatDate } from "../format";
import { segBtn, segGroup, useWidth } from "./timeControls";
import { cx } from "./ui";

export interface GroupPoint {
  date: string;
  value: number;
  /** "57" or "57 µmol/L", as shown. */
  text: string;
  out?: boolean;
  /** Worked out by the app (hollow dot). */
  calculated?: boolean;
}

export interface GroupRow {
  key: string;
  label: string;
  unit: string;
  href?: string;
  points: GroupPoint[];
  range?: { low?: number; high?: number };
}

const SPANS = [
  { key: "all", label: "All", years: Number.POSITIVE_INFINITY },
  { key: "5y", label: "5 years", years: 5 },
  { key: "2y", label: "2 years", years: 2 },
  { key: "1y", label: "1 year", years: 1 },
] as const;

const DAY = 86_400_000;
const ROW_H = 56;
const PAD = 8;

/**
 * Several markers stacked on one time axis, each on its own scale with its own range band, so results
 * that move together can be read together. Choosing a test (pointer, tap or arrow keys) shows every
 * row's value from that date. Nothing is combined or correlated: the rows only share the dates.
 */
export function GroupChart({ rows, label }: { rows: readonly GroupRow[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const [span, setSpan] = useState<(typeof SPANS)[number]["key"]>("all");
  const [table, setTable] = useState(false);
  const allDates = useMemo(() => [...new Set(rows.flatMap((r) => r.points.map((p) => p.date)))].sort(), [rows]);
  const last = allDates.at(-1);
  const years = SPANS.find((s) => s.key === span)!.years;
  const from = last && Number.isFinite(years) ? new Date(Date.parse(last) - years * 365.25 * DAY).toISOString().slice(0, 10) : allDates[0];
  const dates = allDates.filter((d) => !from || d >= from);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const active = chosen && dates.includes(chosen) ? chosen : dates.at(-1);
  if (!last || !from) return null;

  const t0 = Date.parse(from);
  const t1 = Date.parse(last);
  const plotW = Math.max(120, width - PAD * 2);
  const x = (d: string) => PAD + (t1 === t0 ? plotW / 2 : ((Date.parse(d) - t0) / (t1 - t0)) * plotW);

  const onKey = (e: KeyboardEvent) => {
    if (!active) return;
    const i = dates.indexOf(active);
    if (e.key === "ArrowLeft" && i > 0) setChosen(dates[i - 1]);
    else if (e.key === "ArrowRight" && i < dates.length - 1) setChosen(dates[i + 1]);
    else if (e.key === "Home") setChosen(dates[0]);
    else if (e.key === "End") setChosen(dates.at(-1));
    else return;
    e.preventDefault();
  };
  const nearest = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const px = clientX - box.left;
    let best = dates[0]!;
    for (const d of dates) if (Math.abs(x(d) - px) < Math.abs(x(best) - px)) best = d;
    setChosen(best);
  };

  const yearTicks: string[] = [];
  for (let y = Number(from.slice(0, 4)) + 1; y <= Number(last.slice(0, 4)); y++) yearTicks.push(`${y}-01-01`);
  // On narrow screens, label only years far enough apart to read (the lines stay).
  const labelled = new Set<string>();
  let lastX = Number.NEGATIVE_INFINITY;
  for (const d of yearTicks)
    if (x(d) - lastX >= 40) {
      labelled.add(d);
      lastX = x(d);
    }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={segGroup} role="group" aria-label="Time shown">
          {SPANS.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={span === s.key}
              onClick={() => setSpan(s.key)}
              className={cx(segBtn, span === s.key ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink")}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" className="min-h-11 text-sm text-accent underline-offset-2 hover:underline" onClick={() => setTable(!table)}>
          {table ? "Show as a chart" : "Show as a table"}
        </button>
      </div>
      {table ? (
        <GroupTable rows={rows} dates={dates} label={label} />
      ) : (
        <>
          {active && <p className="text-sm text-ink-2">Showing {formatDate(active)}. Tap the chart or use the arrow keys to choose another test.</p>}
          <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
            <div>
              {rows.map((r) => {
                const p = r.points.find((q) => q.date === active);
                return (
                  <div key={r.key} className="flex flex-col justify-center border-b border-line" style={{ height: ROW_H }}>
                    {r.href ? (
                      <a href={r.href} className="truncate text-sm text-ink underline-offset-2 hover:underline">
                        {r.label}
                      </a>
                    ) : (
                      <span className="truncate text-sm text-ink">{r.label}</span>
                    )}
                    <span className={cx("truncate text-sm tabular-nums", p?.out ? "font-medium text-danger" : "text-ink-2")}>
                      {p ? `${p.text}${p.calculated ? " (calc.)" : ""}` : "–"}
                    </span>
                  </div>
                );
              })}
            </div>
            <div
              ref={ref}
              role="group"
              tabIndex={0}
              aria-label={`${label}. Use the arrow keys to move between tests.`}
              onKeyDown={onKey}
              onPointerDown={(e) => nearest(e.clientX)}
              onPointerMove={(e) => e.pointerType === "mouse" && e.buttons === 0 && nearest(e.clientX)}
              className="relative min-w-0 cursor-crosshair rounded-md focus-visible:outline-2 focus-visible:outline-accent"
            >
              {width > 0 && (
                <svg width={width} height={rows.length * ROW_H + 22} aria-hidden="true" className="block">
                  {yearTicks.map((d) => (
                    <g key={d}>
                      <line x1={x(d)} x2={x(d)} y1={0} y2={rows.length * ROW_H} className="stroke-line" strokeDasharray="2 3" />
                      {labelled.has(d) && (
                        <text x={x(d)} y={rows.length * ROW_H + 15} textAnchor="middle" className="fill-ink-2 text-[11px]">
                          {d.slice(0, 4)}
                        </text>
                      )}
                    </g>
                  ))}
                  {rows.map((r, i) => (
                    <Lane key={r.key} row={r} top={i * ROW_H} x={x} dates={dates} />
                  ))}
                  {active && <line x1={x(active)} x2={x(active)} y1={0} y2={rows.length * ROW_H} className="stroke-ink" strokeWidth={1} />}
                </svg>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Lane({ row, top, x, dates }: { row: GroupRow; top: number; x: (d: string) => number; dates: string[] }) {
  const pts = row.points.filter((p) => dates.includes(p.date));
  const vals = [
    ...pts.map((p) => p.value),
    ...(row.range?.low !== undefined ? [row.range.low] : []),
    ...(row.range?.high !== undefined ? [row.range.high] : []),
  ];
  if (pts.length === 0)
    return (
      <g>
        <line x1={0} x2="100%" y1={top + ROW_H} y2={top + ROW_H} className="stroke-line" />
      </g>
    );
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi === lo) {
    lo -= Math.abs(lo) * 0.1 || 1;
    hi += Math.abs(hi) * 0.1 || 1;
  }
  const pad = (hi - lo) * 0.12;
  const y = (v: number) => top + 6 + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (ROW_H - 12);
  const bandTop = row.range?.high !== undefined ? y(row.range.high) : top + 2;
  const bandBottom = row.range?.low !== undefined ? y(row.range.low) : top + ROW_H - 2;
  return (
    <g>
      {row.range && (row.range.low !== undefined || row.range.high !== undefined) && (
        <rect x={0} width="100%" y={bandTop} height={Math.max(0, bandBottom - bandTop)} className="fill-chart-band" fillOpacity={0.12} />
      )}
      <line x1={0} x2="100%" y1={top + ROW_H} y2={top + ROW_H} className="stroke-line" />
      {pts.length > 1 && (
        <polyline
          points={pts.map((p) => `${x(p.date)},${y(p.value)}`).join(" ")}
          fill="none"
          className="stroke-chart-line"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      )}
      {pts.map((p) => (
        <circle
          key={p.date}
          cx={x(p.date)}
          cy={y(p.value)}
          r={3.5}
          strokeWidth={1.5}
          className={cx(p.out ? "stroke-chart-out" : "stroke-chart-line", p.calculated ? "fill-surface" : p.out ? "fill-chart-out" : "fill-chart-line")}
        />
      ))}
    </g>
  );
}

function GroupTable({ rows, dates, label }: { rows: readonly GroupRow[]; dates: string[]; label: string }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="text-ink-2">
          <tr>
            <th className="py-2 pr-3 font-medium">Test</th>
            {rows.map((r) => (
              <th key={r.key} className="py-2 pr-3 font-medium whitespace-nowrap">
                {r.label}
                {r.unit && <span className="block font-normal">{r.unit}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {[...dates].reverse().map((d) => (
            <tr key={d}>
              <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(d)}</td>
              {rows.map((r) => {
                const p = r.points.find((q) => q.date === d);
                return (
                  <td key={r.key} className={cx("py-1.5 pr-3 whitespace-nowrap", p?.out && "font-medium text-danger")}>
                    {p ? `${p.text}${p.out ? " (outside range)" : ""}${p.calculated ? " (calc.)" : ""}` : "–"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
