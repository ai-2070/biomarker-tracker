import { decodeWave, type EcgPaper, type EcgRecording, ecgPaper, ecgSeconds, MM_PER_SECOND } from "@bt/shared/core/ecg";
import { useEffect, useId, useMemo, useState } from "react";
import { formatDate } from "../format";
import { cx } from "./ui";

const WIDE = "(min-width: 1024px)";
const MEDIUM = "(min-width: 640px)";
const secondsNow = () => (window.matchMedia(WIDE).matches ? 10 : window.matchMedia(MEDIUM).matches ? 5 : 2.5);

/** Ten seconds a strip on a large screen, five on a tablet, two and a half on a phone, so squares stay readable. */
function useSecondsPerStrip(): number {
  const [seconds, setSeconds] = useState(secondsNow);
  useEffect(() => {
    const queries = [window.matchMedia(WIDE), window.matchMedia(MEDIUM)];
    const onChange = () => setSeconds(secondsNow());
    for (const q of queries) q.addEventListener("change", onChange);
    return () => {
      for (const q of queries) q.removeEventListener("change", onChange);
    };
  }, []);
  return seconds;
}

const PAPER_SCALE = "Each small square is 0.04 seconds wide and 0.1 millivolts high (25 mm/s, 10 mm/mV).";

/** The whole recording on ECG paper, in strips. The samples are drawn as recorded: no filter, no smoothing. */
export function EcgTrace({ ecg }: { ecg: EcgRecording }) {
  const seconds = useSecondsPerStrip();
  const paper = useMemo(() => {
    const wave = decodeWave(ecg.wave);
    return wave ? ecgPaper(wave, ecg.rate, seconds) : undefined;
  }, [ecg.wave, ecg.rate, seconds]);
  if (!paper) return <p className="text-danger">This recording's samples can't be read.</p>;
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2">
      <div role="img" aria-label={traceLabel(ecg)} className="flex flex-col gap-2">
        {paper.strips.map((s) => (
          <Strip key={s.from} paper={paper} strip={s} className="w-full rounded-md" />
        ))}
      </div>
      <figcaption className="text-sm text-ink-2">
        {PAPER_SCALE} Drawn as recorded, without filtering.
        {paper.cut && " Parts of the trace go beyond the paper and are cut off at its edge."}
      </figcaption>
    </figure>
  );
}

export const traceLabel = (ecg: EcgRecording) =>
  `ECG trace${ecg.lead ? `, ${ecg.lead}` : ""}, ${ecgSeconds(ecg)}, recorded on ${formatDate(ecg.date)}${ecg.time ? ` at ${ecg.time}` : ""}. The app doesn't interpret it.`;

/** One strip of ECG paper: small squares of 1 mm, big ones of 5 mm. `mono` is black and white, for printing. */
export function Strip({
  paper,
  strip,
  className,
  mono = false,
  style,
}: {
  paper: EcgPaper;
  strip: EcgPaper["strips"][number];
  className?: string;
  mono?: boolean;
  style?: React.CSSProperties;
}) {
  const id = useId().replace(/[^\w-]/g, "");
  const small = mono ? "#dcdcdc" : "var(--color-line)";
  const big = mono ? "#a8a8a8" : "var(--color-line-strong)";
  return (
    <svg
      viewBox={`0 0 ${paper.width} ${paper.height}`}
      className={cx("block h-auto", !mono && "border border-line-strong bg-surface", className)}
      style={style}
      aria-hidden="true"
    >
      <defs>
        <pattern id={`${id}s`} width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0H0V1" fill="none" stroke={small} strokeWidth="0.1" />
        </pattern>
        <pattern id={`${id}b`} width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill={`url(#${id}s)`} />
          <path d="M5 0H0V5" fill="none" stroke={big} strokeWidth="0.2" />
        </pattern>
        <clipPath id={`${id}c`}>
          <rect width={paper.width} height={paper.height} />
        </clipPath>
      </defs>
      <rect width={paper.width} height={paper.height} fill={`url(#${id}b)`} />
      <path
        d={strip.path}
        clipPath={`url(#${id}c)`}
        fill="none"
        stroke={mono ? "#000" : "var(--color-ink)"}
        strokeWidth={mono ? 0.25 : 0.3}
        strokeLinejoin="round"
      />
      <text x="1" y={paper.height - 1} fontSize="2.6" fill={mono ? "#333" : "var(--color-ink-2)"}>
        {`${Math.round(strip.from * 10) / 10} s`}
      </text>
    </svg>
  );
}

/** The first seconds of a recording as a small plain line, for lists. Decoration: the row says what matters. */
export function EcgThumb({ ecg, seconds = 4, className }: { ecg: EcgRecording; seconds?: number; className?: string }) {
  const paper = useMemo(() => {
    const wave = decodeWave(ecg.wave);
    if (!wave) return undefined;
    // Every second sample is plenty at this size.
    const thin = wave.slice(0, Math.round(seconds * ecg.rate)).filter((_, i) => i % 2 === 0);
    return ecgPaper(thin, ecg.rate / 2, seconds);
  }, [ecg.wave, ecg.rate, seconds]);
  const strip = paper?.strips[0];
  if (!paper || !strip) return null;
  return (
    <svg viewBox={`0 0 ${seconds * MM_PER_SECOND} ${paper.height}`} className={cx("block h-auto", className)} aria-hidden="true">
      <path d={strip.path} fill="none" stroke="var(--color-chart-line)" strokeWidth="0.5" strokeLinejoin="round" />
    </svg>
  );
}
