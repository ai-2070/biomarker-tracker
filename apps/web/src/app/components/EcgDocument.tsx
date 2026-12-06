import { Field } from "@base-ui/react/field";
import { todayIso } from "@bt/shared/core/dates";
import { ECG_TEXT_LIMITS, type EcgDocument as EcgDocumentEntry } from "@bt/shared/core/ecg";
import { type FormEvent, useEffect, useState } from "react";
import { addEcgDocument, updateEcg } from "../../db/db";
import { localServer } from "../api";
import { type EcgPages, ecgPages } from "../ecgFile";
import { inAndroidApp } from "../platform";
import { keepsFiles as canKeepFiles, fileUrl, uploadFile, useProfiles } from "../profiles";
import { Button, buttonStyles, cx, errorStyles, helpStyles, inputStyles, labelStyles, Notice } from "./ui";

const FILE_TYPES = ".pdf,.png,.jpg,.jpeg,.webp";

/** Adds an ECG document (any PDF or photo, kept as it is), or edits the details of one. */
export function EcgDocumentForm({ entry, onDone, onCancel }: { entry?: EcgDocumentEntry; onDone: (id: string) => void; onCancel: () => void }) {
  const { mode, active } = useProfiles();
  const today = todayIso();
  const [file, setFile] = useState<File | null>(null);
  const [date, setDate] = useState(entry?.date ?? "");
  const [time, setTime] = useState(entry?.time ?? "");
  const [source, setSource] = useState(entry?.source ?? "");
  const [result, setResult] = useState(entry?.result ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keepsFiles = mode === "folders" && canKeepFiles() && !!active;

  const errors = {
    file: !entry && keepsFiles && !file ? "Choose the PDF or photo." : undefined,
    date: !date ? "When was it recorded?" : date > today ? "The date can't be in the future." : undefined,
    source: !source.trim() ? "Say where it's from." : undefined,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    setError(null);
    const details = {
      date,
      ...(time ? { time } : {}),
      source: source.trim(),
      ...(result.trim() ? { result: result.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    let kept: string | undefined;
    try {
      if (entry) {
        await updateEcg(entry.id, { time: undefined, result: undefined, note: undefined, ...details });
        onDone(entry.id);
        return;
      }
      if (file && active) kept = (await uploadFile(active.id, file, `ECG from ${date}`)).name;
      const saved = await addEcgDocument({ ...details, ...(kept ? { file: kept } : {}) });
      onDone(saved.id);
    } catch (cause) {
      // A file whose entry couldn't be saved would be left behind unseen.
      if (kept && active) await localServer.profiles.removeFile.mutate({ id: active.id, name: kept }).catch(() => {});
      setError(cause instanceof Error ? cause.message : "The ECG couldn't be saved.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex max-w-2xl flex-col gap-4">
      {!entry &&
        (keepsFiles ? (
          <div className="flex flex-col gap-1.5">
            <span className={labelStyles}>PDF or photo</span>
            <div className="flex flex-wrap items-center gap-3">
              <label className={cx(buttonStyles.secondary, "cursor-pointer focus-within:outline-2 focus-within:outline-accent")}>
                {file ? "Choose another file" : "Choose a file"}
                <input type="file" accept={FILE_TYPES} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
              {file && <span className="min-w-0 break-all text-ink-2">{file.name}</span>}
            </div>
            <p className={helpStyles}>Kept as it is in your profile folder. The app doesn't read anything from it, and it isn't sent anywhere.</p>
            {tried && errors.file && <p className={errorStyles}>{errors.file}</p>}
          </div>
        ) : (
          <Notice>
            {inAndroidApp() ? "The phone app can't keep files yet." : "This copy of the app runs only in your browser and can't keep files."} You can still
            write down the details.
          </Notice>
        ))}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field.Root invalid={tried && !!errors.date} className="flex min-w-0 flex-col gap-1.5">
          <Field.Label className={labelStyles}>Date recorded</Field.Label>
          <Field.Control type="date" min="1900-01-01" max={today} value={date} onValueChange={setDate} className={inputStyles} />
          <Field.Error match={tried && !!errors.date} className={errorStyles}>
            {errors.date}
          </Field.Error>
        </Field.Root>
        <Field.Root className="flex min-w-0 flex-col gap-1.5">
          <Field.Label className={labelStyles}>Time (optional)</Field.Label>
          <Field.Control type="time" value={time} onValueChange={setTime} className={inputStyles} />
        </Field.Root>
      </div>
      <Field.Root invalid={tried && !!errors.source} className="flex min-w-0 flex-col gap-1.5">
        <Field.Label className={labelStyles}>Where it's from</Field.Label>
        <Field.Control
          value={source}
          onValueChange={setSource}
          maxLength={ECG_TEXT_LIMITS.source}
          placeholder="e.g. Galaxy Watch, or 12-lead ECG at the clinic"
          className={inputStyles}
        />
        <Field.Error match={tried && !!errors.source} className={errorStyles}>
          {errors.source}
        </Field.Error>
      </Field.Root>
      <Field.Root className="flex min-w-0 flex-col gap-1.5">
        <Field.Label className={labelStyles}>Result as printed (optional)</Field.Label>
        <Field.Control value={result} onValueChange={setResult} maxLength={ECG_TEXT_LIMITS.result} className={inputStyles} />
        <Field.Description className={helpStyles}>
          Copy the words on the report. If you ask Brain about your health, it sees the date, where it's from and this, never the file or your note.
        </Field.Description>
      </Field.Root>
      <Field.Root className="flex min-w-0 flex-col gap-1.5">
        <Field.Label className={labelStyles}>Your note (optional)</Field.Label>
        <Field.Control
          render={<textarea rows={3} />}
          value={note}
          onValueChange={setNote}
          maxLength={ECG_TEXT_LIMITS.note}
          className={cx(inputStyles, "h-auto py-2")}
        />
      </Field.Root>
      {error && (
        <Notice tone="danger" role="alert">
          {error}
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The kept file itself, drawn on this computer: a photo, or a PDF's pages. */
export function EcgDocumentFile({ name }: { name: string }) {
  const { active } = useProfiles();
  const [drawn, setDrawn] = useState<EcgPages | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const profileId = active?.id;

  useEffect(() => {
    if (!profileId) return;
    let stopped = false;
    setDrawn(null);
    setMissing(null);
    ecgPages(profileId, name)
      .then((d) => {
        if (!stopped) setDrawn(d);
      })
      .catch((e: unknown) => {
        if (!stopped) setMissing(e instanceof Error ? e.message : "The file couldn't be shown.");
      });
    return () => {
      stopped = true;
    };
  }, [profileId, name]);

  if (!profileId) return null;
  return (
    <div className="flex flex-col items-start gap-3">
      {missing ? (
        <Notice tone="warn">{missing}</Notice>
      ) : !drawn ? (
        <p role="status" className="text-ink-2">
          Opening the document…
        </p>
      ) : (
        <div className="flex w-full flex-col gap-3">
          {drawn.pages.map((src, i) => (
            <img
              key={i}
              src={src}
              alt={`Page ${i + 1} of the ECG document. The app doesn't read it.`}
              className="h-auto max-w-full rounded-lg border border-line bg-white"
            />
          ))}
          {drawn.total > drawn.pages.length && (
            <p className={helpStyles}>
              The first {drawn.pages.length} of {drawn.total} pages. Open the original for the rest.
            </p>
          )}
        </div>
      )}
      <a href={fileUrl(profileId, name)} target="_blank" rel="noopener noreferrer" className={buttonStyles.secondary}>
        Open the original
      </a>
    </div>
  );
}
