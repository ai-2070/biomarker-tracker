import { useLiveQuery } from "dexie-react-hooks";
import { getProfile } from "../../db/db";
import { DoctorReportExport } from "../components/DoctorReportExport";
import { PageTitle } from "../components/ui";
import { useAllMeasurements } from "../hooks";

/**
 * The doctor-ready report on its own page (the user's request, 2026-12-06: easier to reach than Settings).
 * Reached from the menu (Health), each profile on the Profiles page, and a link in Settings → Your data.
 */
export function ReportPage() {
  const all = useAllMeasurements();
  const profile = useLiveQuery(() => getProfile(), []);
  return (
    <>
      <PageTitle sub="A readable summary of your results to bring to an appointment, printed or saved as a PDF.">Doctor report</PageTitle>
      {profile && all ? <DoctorReportExport profile={profile} measurements={all} /> : <p className="text-ink-2">Loading…</p>}
    </>
  );
}
