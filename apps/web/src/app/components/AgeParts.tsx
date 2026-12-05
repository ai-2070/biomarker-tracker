import { formatYears } from "../format";

export interface YearPart {
  key: string;
  label: string;
  /** "5.1 → 5.8 mmol/L". */
  detail?: string;
  href?: string;
  years: number;
}

/** "+0.8 years", "−1.2 years", "0.0 years". */
export function signedYears(years: number): string {
  const r = Math.round(years * 10) / 10;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${formatYears(Math.abs(r))} ${Math.abs(r) === 1 ? "year" : "years"}`;
}

/**
 * Bars that add years (right) or take them off (left), from a split that adds up exactly. Each row
 * also says its number in words, so the bars are never the only way to read it.
 */
export function YearParts({ parts, label }: { parts: readonly YearPart[]; label: string }) {
  const max = Math.max(0.5, ...parts.map((p) => Math.abs(p.years)));
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-line border-y border-line">
      {parts.map((p) => {
        const share = (Math.abs(p.years) / max) * 50;
        const name = p.href ? (
          <a href={p.href} className="text-ink underline-offset-2 hover:underline">
            {p.label}
          </a>
        ) : (
          p.label
        );
        return (
          <li key={p.key} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_6.5rem] sm:items-center">
            <div className="min-w-0">
              <p className="text-ink">{name}</p>
              {p.detail && <p className="text-sm text-ink-2 tabular-nums">{p.detail}</p>}
            </div>
            <div className="relative h-3" aria-hidden="true">
              <span className="absolute inset-y-[-4px] left-1/2 w-px bg-line-strong" />
              {Math.abs(p.years) >= 0.05 && (
                <span
                  className={`absolute inset-y-0 rounded-sm ${p.years > 0 ? "bg-warn" : "bg-ok"}`}
                  style={p.years > 0 ? { left: "50%", width: `${share}%` } : { right: "50%", width: `${share}%` }}
                />
              )}
            </div>
            <p className="text-sm font-medium tabular-nums sm:text-right">{signedYears(p.years)}</p>
          </li>
        );
      })}
    </ul>
  );
}
