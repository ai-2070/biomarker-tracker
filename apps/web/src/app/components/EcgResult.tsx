import type { EcgEntry } from "@bt/shared/core/ecg";
import { formatDate } from "../format";

/** "Nov 26, 2026, 08:15". */
export const ecgWhen = (e: Pick<EcgEntry, "date" | "time">) => `${formatDate(e.date)}${e.time ? `, ${e.time}` : ""}`;

/** The device's or clinic's own words, always with who said them. */
export function ReportedResult({ ecg }: { ecg: EcgEntry }) {
  if (!ecg.result) return <span className="text-ink-2">No result given</span>;
  return (
    <span>
      <span className="text-ink-2">{ecg.kind === "recording" ? `${ecg.source} reported:` : "Result as printed:"}</span>{" "}
      <span className="font-medium">“{ecg.result}”</span>
    </span>
  );
}
