import { Field } from "@base-ui/react/field";
import { ECG_TEXT_LIMITS, type EcgEntry, ecgSeconds } from "@bt/shared/core/ecg";
import { useState } from "react";
import { deleteEcg, updateEcg } from "../../db/db";
import { localServer } from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EcgDocumentFile, EcgDocumentForm } from "../components/EcgDocument";
import { ecgWhen, ReportedResult } from "../components/EcgResult";
import { EcgThumb, EcgTrace } from "../components/EcgTrace";
import { PlusIcon } from "../components/icons";
import { Button, backLinkStyles, Card, cx, helpStyles, inputStyles, LinkButton, labelStyles, linkCardStyles, Notice, PageTitle } from "../components/ui";
import { useEcgs } from "../hooks";
import { useProfiles } from "../profiles";
import { href, navigate } from "../router";
import { deviceNow } from "../wording";

const back = backLinkStyles;

function Emergency() {
  return (
    <Notice tone="warn" title="Chest pain, fainting, or trouble breathing? Call emergency services now.">
      A watch ECG can't detect a heart attack, and a result that looks fine doesn't rule one out.
    </Notice>
  );
}

export function EcgPage({ id, add }: { id?: string; add: boolean }) {
  const ecgs = useEcgs();
  if (!ecgs) return <p className="text-ink-2">Loading…</p>;
  if (id) return <EcgDetail id={id} ecgs={ecgs} />;
  return <EcgList ecgs={ecgs} add={add} />;
}

function EcgList({ ecgs, add }: { ecgs: EcgEntry[]; add: boolean }) {
  return (
    <>
      <a href={href({ name: "body" })} className={back}>
        <span aria-hidden="true" className="text-xl leading-none">
          ←
        </span>{" "}
        Body
      </a>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <PageTitle sub="Recordings from an Apple Watch, and ECGs from any other device or clinic, kept together to show a doctor.">ECG</PageTitle>
        {!add && (
          <div className="flex flex-wrap gap-2">
            <LinkButton variant="secondary" href={href({ name: "device-import" })}>
              Import from Apple Health
            </LinkButton>
            <LinkButton href={href({ name: "ecg", add: true })}>
              <PlusIcon />
              Add a PDF or photo
            </LinkButton>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-5">
        <Emergency />
        {add && (
          <Card className="animate-enter">
            <h2 className="mb-4 font-serif text-2xl font-normal">Add an ECG document</h2>
            <EcgDocumentForm onDone={(saved) => navigate({ name: "ecg", id: saved })} onCancel={() => navigate({ name: "ecg" })} />
          </Card>
        )}
        {ecgs.length === 0 ? (
          !add && (
            <Card className="flex flex-col gap-2">
              <h2 className="font-serif text-2xl font-normal">No ECGs yet</h2>
              <p className="max-w-3xl text-ink-2">
                On an iPhone: Health app → your picture → Export All Health Data, then choose the zip under Import from a device. Every ECG in it is read on{" "}
                {deviceNow()}. For any other watch or a clinic's ECG, add the PDF or a photo of it.
              </p>
            </Card>
          )
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {ecgs.map((e) => (
              <li key={e.id}>
                <a href={href({ name: "ecg", id: e.id })} className={cx(linkCardStyles, "flex h-full flex-col gap-2 p-4 text-ink no-underline")}>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-medium">{ecgWhen(e)}</span>
                    <span className="text-sm text-ink-2">{e.kind === "document" ? `${e.source} · document` : ecgSeconds(e)}</span>
                  </span>
                  <ReportedResult ecg={e} />
                  {e.kind === "recording" && <EcgThumb ecg={e} className="w-full" />}
                </a>
              </li>
            ))}
          </ul>
        )}
        <About />
      </div>
    </>
  );
}

function About() {
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-serif text-xl font-normal">What this page does and doesn't do</h2>
      <ul className="flex max-w-3xl list-disc flex-col gap-1.5 pl-5 text-sm text-ink-2">
        <li>An ECG (electrocardiogram) is a recording of the heart's electrical signals. A doctor reads it; this app doesn't.</li>
        <li>
          Results are the watch's or clinic's own words. The app works nothing out from a trace: no heart rate, no intervals, no rhythm. Brain sees only the
          date, the source, the quoted result and symptoms noted on the watch.
        </li>
        <li>A watch records one lead for about 30 seconds. A clinic's ECG usually has 12 and shows things a watch can't.</li>
        <li>Show your doctor any result you're unsure of or that worries you, and tell them how you felt, whatever the watch said.</li>
      </ul>
    </Card>
  );
}

function EcgDetail({ id, ecgs }: { id: string; ecgs: EcgEntry[] }) {
  const { active } = useProfiles();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ecg = ecgs.find((e) => e.id === id);
  if (!ecg)
    return (
      <>
        <a href={href({ name: "ecg" })} className={back}>
          <span aria-hidden="true" className="text-xl leading-none">
            ←
          </span>{" "}
          ECG
        </a>
        <PageTitle sub="It may have been deleted.">This ECG isn't here</PageTitle>
      </>
    );

  async function remove(e: EcgEntry) {
    try {
      // The entry first: a file left behind is still listed in Settings, an entry without its file is confusing.
      await deleteEcg(e.id);
      if (e.kind === "document" && e.file && active) await localServer.profiles.removeFile.mutate({ id: active.id, name: e.file }).catch(() => {});
      navigate({ name: "ecg" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The ECG couldn't be deleted.");
    }
  }

  const facts: [string, string | undefined][] =
    ecg.kind === "recording"
      ? [
          ["Symptoms noted on the watch", ecg.symptoms],
          ["Length", ecgSeconds(ecg)],
          ["Lead", ecg.lead],
          ["Samples", `${Math.round(ecg.rate * 10) / 10} a second`],
          ["Device", [ecg.source, ecg.device].filter(Boolean).join(", ")],
          ["ECG software", ecg.software],
        ]
      : [["Where it's from", ecg.source]];

  return (
    <>
      <a href={href({ name: "ecg" })} className={back}>
        <span aria-hidden="true" className="text-xl leading-none">
          ←
        </span>{" "}
        ECG
      </a>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <PageTitle sub={<ReportedResult ecg={ecg} />}>{`ECG, ${ecgWhen(ecg)}`}</PageTitle>
        <div className="flex flex-wrap gap-2">
          {ecg.kind === "document" && !editing && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit details
            </Button>
          )}
          <ConfirmDialog
            trigger="Delete"
            title="Delete this ECG?"
            description={
              ecg.kind === "recording"
                ? "The recording is removed from this profile. Importing the same Apple Health export again would bring it back."
                : "Its details and the kept file are removed from this profile."
            }
            confirmLabel="Delete ECG"
            onConfirm={() => remove(ecg)}
          />
        </div>
      </div>
      <div className="flex flex-col gap-5">
        {error && (
          <Notice tone="danger" role="alert">
            {error}
          </Notice>
        )}
        <Emergency />
        {editing && ecg.kind === "document" ? (
          <Card>
            <EcgDocumentForm entry={ecg} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
          </Card>
        ) : (
          <>
            <Card className="min-w-0">
              {ecg.kind === "recording" ? (
                <EcgTrace ecg={ecg} />
              ) : ecg.file ? (
                <EcgDocumentFile name={ecg.file} />
              ) : (
                <p className="text-ink-2">The file isn't kept with this entry.</p>
              )}
            </Card>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="flex flex-col gap-3">
                <h2 className="font-serif text-xl font-normal">{ecg.kind === "recording" ? "From the file" : "Details"}</h2>
                <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5">
                  {facts.map(
                    ([label, value]) =>
                      value && (
                        <div key={label} className="contents">
                          <dt className="text-ink-2">{label}</dt>
                          <dd className="break-words">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
                <p className={helpStyles}>
                  To show a doctor: include it in the{" "}
                  <a href={href({ name: "data", tab: "data" })} className="text-accent">
                    doctor-ready report
                  </a>
                  .
                </p>
              </Card>
              {ecg.kind === "recording" ? (
                <NoteCard key={ecg.id} ecg={ecg} />
              ) : (
                ecg.note && (
                  <Card className="flex flex-col gap-2">
                    <h2 className="font-serif text-xl font-normal">Your note</h2>
                    <p className="whitespace-pre-wrap text-ink-2">{ecg.note}</p>
                  </Card>
                )
              )}
            </div>
          </>
        )}
        <About />
      </div>
    </>
  );
}

function NoteCard({ ecg }: { ecg: EcgEntry }) {
  const [note, setNote] = useState(ecg.note ?? "");
  const [state, setState] = useState<"idle" | "saved" | string>("idle");
  async function save() {
    try {
      await updateEcg(ecg.id, { note: note.trim() || undefined });
      setState("saved");
    } catch (e) {
      setState(e instanceof Error ? e.message : "The note couldn't be saved.");
    }
  }
  return (
    <Card className="flex flex-col gap-3">
      <Field.Root className="flex flex-col gap-1.5">
        <Field.Label className={labelStyles}>Your note</Field.Label>
        <Field.Control
          render={<textarea rows={4} />}
          value={note}
          onValueChange={(v) => {
            setNote(v);
            setState("idle");
          }}
          maxLength={ECG_TEXT_LIMITS.note}
          placeholder="How you felt, what you were doing"
          className={cx(inputStyles, "h-auto py-2")}
        />
        <Field.Description className={helpStyles}>Stays here: never sent to Brain.</Field.Description>
      </Field.Root>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={note.trim() === (ecg.note ?? "")} onClick={() => void save()}>
          Save note
        </Button>
        {state !== "idle" && (
          <span role="status" className={cx("text-sm", state === "saved" ? "text-ink-2" : "text-danger")}>
            {state === "saved" ? "Saved." : state}
          </span>
        )}
      </div>
    </Card>
  );
}
