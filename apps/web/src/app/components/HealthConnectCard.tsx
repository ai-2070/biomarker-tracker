import { todayIso } from "@bt/shared/core/dates";
import { HC_PERMISSIONS, healthConnectReadings } from "@bt/shared/core/importers/healthConnect";
import { useCallback, useEffect, useState } from "react";
import { saveDeviceMeasurements } from "../../db/db";
import { formatDate } from "../format";
import { ALL_PERMISSIONS, type HcStatus, hcGranted, hcOpenSettings, hcRead, hcRequest, hcStatus, lastRead, readFrom, setLastRead } from "../healthConnect";
import { BIOMARKER_MAP, shortName } from "../knowledge";
import { useProfiles } from "../profiles";
import { Button, Card, Notice } from "./ui";

const LABELS: Record<keyof typeof HC_PERMISSIONS, string> = {
  steps: "Steps",
  heartRate: "Heart rate",
  restingHeartRate: "Resting heart rate",
  hrv: "Heart rate variability",
  oxygen: "Blood oxygen",
  weight: "Weight",
  bodyFat: "Body fat",
  bloodPressure: "Blood pressure",
  glucose: "Blood glucose",
  vo2max: "VO₂max",
  sleep: "Sleep",
  exercise: "Exercise",
  history: "Data from before you connected",
};

/**
 * Health Connect on the Android app: connect (Android asks for each type), read what's allowed, and save
 * it as daily values with the same rules as the device import. Re-reading updates days already saved.
 */
export function HealthConnectCard() {
  const [status, setStatus] = useState<HcStatus | undefined>();
  const [granted, setGranted] = useState<Set<string> | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ added: number; updated: number; kinds: string[]; dropped: number; from: string } | null>(null);
  const [error, setError] = useState("");
  // Reads are remembered per profile: another person on this phone starts from their whole history.
  const profileId = useProfiles().active?.id;

  const refresh = useCallback(async () => {
    try {
      const s = await hcStatus();
      setStatus(s.status);
      if (s.status === "available") setGranted(await hcGranted());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  // Back from Health Connect's or Android's settings: show the permissions as they are now.
  useEffect(() => {
    const back = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [refresh]);

  async function connect() {
    setError("");
    try {
      setGranted(await hcRequest(ALL_PERMISSIONS));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function readNow(everything = false) {
    if (!profileId) return;
    setError("");
    setResult(null);
    const allowed = granted ?? (await hcGranted());
    const from = readFrom(profileId, allowed, everything);
    const to = todayIso();
    try {
      setBusy("Asking Health Connect…");
      const data = await hcRead(from, to, (what) => setBusy(`Reading ${what}…`));
      setBusy("Saving…");
      const { readings, dropped } = healthConnectReadings(data);
      const saved = readings.length ? await saveDeviceMeasurements(readings) : { added: 0, updated: 0 };
      setLastRead(profileId, to, allowed);
      setResult({
        ...saved,
        kinds: [...new Set(readings.map((r) => r.biomarkerId))],
        dropped: Object.values(dropped).reduce((s, n) => s + (n ?? 0), 0),
        from,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const allowed = granted ? (Object.keys(HC_PERMISSIONS) as (keyof typeof HC_PERMISSIONS)[]).filter((k) => granted.has(HC_PERMISSIONS[k])) : [];
  const last = profileId ? lastRead(profileId)?.date : undefined;
  const missing = granted ? (Object.keys(HC_PERMISSIONS) as (keyof typeof HC_PERMISSIONS)[]).filter((k) => !granted.has(HC_PERMISSIONS[k])) : [];

  return (
    <Card className="mb-6 flex flex-col gap-3">
      <h2 className="font-serif text-2xl font-normal">Health Connect</h2>
      {status === undefined && !error && <p className="text-ink-2">Checking Health Connect…</p>}
      {status === "unavailable" && (
        <p className="text-ink-2">
          Health Connect isn't on this phone. It's part of Android 14 and newer; on Android 9 to 13, install Google's Health Connect app, then come back.
        </p>
      )}
      {status === "update-required" && <p className="text-ink-2">Health Connect needs an update before the app can read it. Update it, then come back.</p>}
      {status === "available" && (
        <>
          <p className="text-ink-2">
            Reads what your watch, ring or phone apps write to Health Connect, only the types you allow, and saves one value a day, as the import from files
            does. It only reads; nothing leaves this phone except to your own computer, if you pair it.
          </p>
          {allowed.length === 0 ? (
            <Button className="self-start" onClick={() => void connect()}>
              Connect Health Connect
            </Button>
          ) : (
            <>
              <p className="text-sm">
                <span className="font-medium">Allowed:</span> {allowed.map((k) => LABELS[k]).join(", ")}.
              </p>
              {missing.length > 0 && (
                <p className="text-sm text-ink-2">
                  <span className="font-medium text-ink">Not allowed:</span> {missing.map((k) => LABELS[k]).join(", ")}.
                </p>
              )}
              {!allowed.includes("history") && (
                <p className="text-sm text-ink-2">Without "data from before you connected", Health Connect only gives the last 30 days.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button disabled={!!busy} onClick={() => void readNow()}>
                  {busy ?? (last ? "Read new data" : "Read my data")}
                </Button>
                {last && (
                  <Button variant="secondary" disabled={!!busy} onClick={() => void readNow(true)}>
                    Read everything again
                  </Button>
                )}
                {/* Android shows its permission screen only for types not allowed yet, so this appears only then. */}
                {missing.length > 0 && (
                  <Button variant="secondary" disabled={!!busy} onClick={() => void connect()}>
                    Allow the rest
                  </Button>
                )}
                <Button
                  variant="quiet"
                  onClick={() =>
                    void hcOpenSettings().then(
                      () => setError(""),
                      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
                    )
                  }
                >
                  Change permissions
                </Button>
              </div>
              {last && !busy && <p className="text-xs text-ink-2">Last read up to {formatDate(last)}.</p>}
            </>
          )}
        </>
      )}
      {result && (
        <Notice
          role="status"
          title={result.added + result.updated === 0 ? "Nothing new" : `Saved ${result.added} new and updated ${result.updated} daily values`}
        >
          {result.kinds.length > 0 && (
            <>
              From {formatDate(result.from)}: {result.kinds.map((id) => shortName(BIOMARKER_MAP.get(id)!)).join(", ")}.{" "}
            </>
          )}
          {result.dropped > 0 && `${result.dropped} impossible ${result.dropped === 1 ? "value was" : "values were"} left out.`}
        </Notice>
      )}
      {error && (
        <Notice tone="warn" title="Health Connect">
          {error}
        </Notice>
      )}
    </Card>
  );
}
