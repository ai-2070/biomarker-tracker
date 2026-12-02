import type { EcgEntry } from "@bt/shared/core/ecg";
import { href } from "../../router";
import { ecgWhen, ReportedResult } from "../EcgResult";
import { EcgThumb } from "../EcgTrace";
import { PlusIcon } from "../icons";
import { cx, LinkButton, linkCardStyles } from "../ui";

/** The latest ECG on the Body page, with a way to the rest. */
export function EcgSection({ ecgs }: { ecgs: EcgEntry[] }) {
  const latest = ecgs[0];
  return (
    <section aria-labelledby="body-ecg" className="flex flex-col gap-3">
      <h2 id="body-ecg" className="font-serif text-2xl font-normal">
        ECG
      </h2>
      {latest ? (
        <a
          href={href({ name: "ecg" })}
          className={cx(linkCardStyles, "grid items-center gap-4 p-5 text-ink no-underline", latest.kind === "recording" && "lg:grid-cols-2")}
        >
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-sm text-ink-2">
              Latest, {ecgWhen(latest)}
              {latest.kind === "document" && ` · ${latest.source}`}
            </span>
            <ReportedResult ecg={latest} />
            <span className="mt-1 text-sm font-medium text-accent">{ecgs.length === 1 ? "See it" : `See all ${ecgs.length}`}</span>
          </span>
          {latest.kind === "recording" && <EcgThumb ecg={latest} className="w-full" />}
        </a>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-ink-2">Keep ECGs from an Apple Watch (with its Apple Health export), any other watch or a clinic (PDF or photo).</p>
          <LinkButton variant="secondary" href={href({ name: "ecg", add: true })} className="shrink-0">
            <PlusIcon />
            Add an ECG
          </LinkButton>
        </div>
      )}
    </section>
  );
}
