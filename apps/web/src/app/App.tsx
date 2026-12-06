import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { db, deleteEverything, ensureExampleSleepData, forgetBrowserAiKey, getProfile, isOnboarded } from "../db/db";
import { localServer } from "./api";
import { openBrain } from "./brain/store";
import { AppShell, PlainShell } from "./components/AppShell";
import { Notice } from "./components/ui";
import { AddResult } from "./pages/AddResult";
import { BodyPage } from "./pages/BodyPage";
import { BloodDashboardPage } from "./pages/DashboardPage";
import { DeviceImportPage } from "./pages/DeviceImportPage";
import { DevicesPage } from "./pages/DevicesPage";
import { ExperimentPage } from "./pages/ExperimentsPage";
import { HabitsPage } from "./pages/HabitsPage";
import { HomePage } from "./pages/HomePage";
import { ImportPage } from "./pages/ImportPage";
import { IntakePage } from "./pages/IntakePage";
import { NotFound } from "./pages/NotFound";
import { Overview } from "./pages/Overview";
import { PhenoAgePage } from "./pages/PhenoAgePage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { ReportPage } from "./pages/ReportPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SetupPage } from "./pages/SetupPage";
import { inAndroidApp } from "./platform";
import {
  claimWorkingCopy,
  createProfile,
  hasBrowserData,
  listProfiles,
  loadedProfileId,
  loadIntoBrowser,
  type ProfileSummary,
  ProfilesContext,
  type ProfilesState,
  startSaving,
} from "./profiles";
import { href, type Route, useRoute } from "./router";

// The chart library is large; load it only when a marker page is opened.
const PeriodSummaryPage = lazy(() => import("./pages/PeriodSummaryPage").then((m) => ({ default: m.PeriodSummaryPage })));
const MarkerGroupPage = lazy(() => import("./pages/MarkerGroupPage").then((m) => ({ default: m.MarkerGroupPage })));
const TestSummaryPage = lazy(() => import("./pages/TestSummaryPage").then((m) => ({ default: m.TestSummaryPage })));
const MarkerPage = lazy(() => import("./pages/MarkerPage").then((m) => ({ default: m.MarkerPage })));
const SupplementsPage = lazy(() => import("./pages/SupplementsPage").then((m) => ({ default: m.SupplementsPage })));
const WholeFoodsPage = lazy(() => import("./pages/WholeFoodsPage").then((m) => ({ default: m.WholeFoodsPage })));
const WholeFoodPage = lazy(() => import("./pages/WholeFoodsPage").then((m) => ({ default: m.WholeFoodPage })));
const LifestylePage = lazy(() => import("./pages/LifestylePage").then((m) => ({ default: m.LifestylePage })));
const LifestyleItemPage = lazy(() => import("./pages/LifestylePage").then((m) => ({ default: m.LifestyleItemPage })));
const NutrientPage = lazy(() => import("./pages/NutrientPage").then((m) => ({ default: m.NutrientPage })));
const EcgPage = lazy(() => import("./pages/EcgPage").then((m) => ({ default: m.EcgPage })));
const TryChangePage = lazy(() => import("./pages/TryChangePage").then((m) => ({ default: m.TryChangePage })));
const PlansPage = lazy(() => import("./pages/PlansPage").then((m) => ({ default: m.PlansPage })));
const PlanPage = lazy(() => import("./pages/PlanPage").then((m) => ({ default: m.PlanPage })));
const MealsPage = lazy(() => import("./pages/MealsPage").then((m) => ({ default: m.MealsPage })));
const MealPage = lazy(() => import("./pages/MealPage").then((m) => ({ default: m.MealPage })));

type Boot =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "setup"; mode: "folders" | "browser"; existing: number; root?: string }
  | { state: "choose"; profiles: ProfileSummary[]; root?: string }
  | { state: "ready"; mode: "folders" | "browser"; profiles: ProfileSummary[]; activeId: string | null; root?: string };

/** Works out what to show first: setup, a profile chooser, or the open profile (loaded into this browser). */
async function boot(): Promise<Boot> {
  // Static and folder-backed tabs share IndexedDB: both must participate in ownership.
  if (navigator.locks) await claimWorkingCopy();
  const server = await localServer.status.query().then(
    (s) => (s.app === "biomarker-tracker" ? s : null),
    () => null,
  );
  const existing = await db.measurements.count();
  // The Android app keeps profiles in the phone's own store, like the server's folders (phoneProfiles.ts).
  if (!server && !inAndroidApp()) {
    if (!(await isOnboarded())) return { state: "setup", mode: "browser", existing };
    await ensureExampleSleepData();
    return { state: "ready", mode: "browser", profiles: [], activeId: null };
  }

  await claimWorkingCopy();
  const { profiles, active, root } = await listProfiles();
  const loaded = await loadedProfileId();
  // A folder deleted while the app was closed is not an unowned browser profile to migrate.
  if (loaded && !profiles.some((p) => p.id === loaded)) await deleteEverything();
  if (profiles.length === 0) return { state: "setup", mode: "folders", existing: await db.measurements.count(), root };
  // Preserve all unowned person data before replacing this origin's working copy.
  if (!loaded && (await hasBrowserData())) {
    const person = await getProfile();
    await createProfile({ ...person, name: person.name || (inAndroidApp() ? "Saved on this phone" : "Saved from this browser") }, { fromBrowser: true });
    return boot();
  }
  if (!active) return { state: "choose", profiles, root };
  if (loaded !== active) await loadIntoBrowser(active);
  await ensureExampleSleepData();
  startSaving(active);
  return { state: "ready", mode: "folders", profiles, activeId: active, root };
}

export function App() {
  const route = useRoute();
  const [b, setB] = useState<Boot>({ state: "loading" });

  useEffect(() => {
    // API keys used to be kept in the browser; they now live only with the local server.
    void forgetBrowserAiKey();
    boot().then(setB, (e: unknown) => setB({ state: "error", message: e instanceof Error ? e.message : "The app couldn't start." }));
  }, []);

  const refresh = useCallback(async () => {
    if (b.state !== "ready" || b.mode !== "folders") return;
    const { profiles } = await listProfiles();
    setB({ ...b, profiles });
  }, [b]);

  if (b.state === "loading") return <PlainShell>{<p className="animate-fade text-ink-2">Opening…</p>}</PlainShell>;
  if (b.state === "error")
    return (
      <PlainShell>
        <Notice tone="danger" title="The app couldn't start">
          {b.message}
        </Notice>
      </PlainShell>
    );
  if (b.state === "setup")
    return (
      <PlainShell>
        <SetupPage mode={b.mode} first existingResults={b.existing} folderRoot={b.root} />
      </PlainShell>
    );
  if (b.state === "choose")
    return (
      <PlainShell>
        <ProfilesPage choosing={{ profiles: b.profiles }} onNew={() => setB({ state: "setup", mode: "folders", existing: 0, root: b.root })} />
      </PlainShell>
    );

  const ctx: ProfilesState = { mode: b.mode, profiles: b.profiles, active: b.profiles.find((p) => p.id === b.activeId) ?? null, refresh };
  return (
    <ProfilesContext.Provider value={ctx}>
      {/* Every page uses the dashboard width; pages keep text at a readable measure and use the room for side columns. */}
      <AppShell route={route} wide>
        <Suspense fallback={<p className="text-ink-2">Loading…</p>}>
          {/* Keyed by page, so each page fades in when you go to it. */}
          <div key={pageKey(route)} className="animate-enter">
            <Page route={route} root={b.root} mode={b.mode} />
          </div>
        </Suspense>
      </AppShell>
    </ProfilesContext.Provider>
  );
}

function Page({ route, root, mode }: { route: Route; root?: string; mode: "folders" | "browser" }) {
  switch (route.name) {
    case "dashboard":
      return <HomePage />;
    case "blood":
      return <BloodDashboardPage />;
    case "groups":
      return <MarkerGroupPage id={route.id} />;
    case "test-summary":
      return <TestSummaryPage date={route.date} />;
    case "period-summary":
      return <PeriodSummaryPage year={route.year} />;
    case "body":
      return <BodyPage />;
    case "device-import":
      return <DeviceImportPage />;
    case "devices":
      return <DevicesPage />;
    case "report":
      return <ReportPage />;
    case "overview":
      return <Overview show={route.show} />;
    case "add":
      // Key resets the form when arriving from a different marker page.
      return <AddResult key={`${route.kind ?? ""}|${route.marker ?? ""}`} initialMarker={route.marker} initialKind={route.kind} />;
    case "marker":
      // Keyed so switching markers never shows the previous marker's results while loading.
      return <MarkerPage key={route.id} id={route.id} section={route.section} />;
    case "data":
      return <SettingsPage tab={route.tab} />;
    case "assistant":
      return <OpenBrain ask={route.ask} />;
    case "phenoage":
      return <PhenoAgePage />;
    case "import":
      return <ImportPage />;
    case "habits":
      // Keyed so a new "add" link opens a fresh form.
      return (
        <HabitsPage
          key={`${route.add ?? ""}|${route.marker ?? ""}|${route.meal ?? ""}|${route.type ?? ""}`}
          add={route.add}
          marker={route.marker}
          meal={route.meal}
          type={route.type}
        />
      );
    case "wholefoods":
      return <WholeFoodsPage />;
    case "wholefood":
      return <WholeFoodPage key={route.id} id={route.id} />;
    case "lifestyle":
      return <LifestylePage />;
    case "lifestyle-item":
      return <LifestyleItemPage key={route.id} id={route.id} />;
    case "experiment":
      return <ExperimentPage key={route.id} id={route.id} />;
    case "supplements":
      return <SupplementsPage kind={route.kind} />;
    case "nutrient":
      return <NutrientPage key={route.id} id={route.id} />;
    case "ecg":
      return <EcgPage key={route.id ?? ""} id={route.id} add={route.add === true} />;
    case "try":
      return <TryChangePage key={route.marker ?? ""} marker={route.marker} />;
    case "plans":
      return <PlansPage />;
    case "plan":
      return <PlanPage key={route.id} id={route.id} />;
    case "meals":
      return <MealsPage key={route.section ?? ""} section={route.section} />;
    case "intake":
      return <IntakePage />;
    case "meal":
      return <MealPage key={route.id} id={route.id} />;
    case "example-meal":
      return <MealPage key={`example-${route.id}`} id={route.id} example />;
    case "setup":
      return <SetupPage mode={mode} first={false} existingResults={0} folderRoot={root} />;
    case "profiles":
      return <ProfilesPage />;
    case "not-found":
      return <NotFound />;
  }
}

/** Same page (e.g. another settings tab) keeps its key, so only real page changes animate. */
/** Old "Ask" links (#/assistant?ask=…): open Brain over the dashboard. */
function OpenBrain({ ask }: { ask?: string }) {
  useEffect(() => {
    openBrain(ask ? { draft: ask } : {});
    location.replace(href({ name: "dashboard" }));
  }, [ask]);
  return null;
}

function pageKey(route: Route): string {
  return route.name === "marker" ||
    route.name === "experiment" ||
    route.name === "nutrient" ||
    route.name === "plan" ||
    route.name === "meal" ||
    route.name === "example-meal"
    ? `${route.name}/${route.id}`
    : route.name;
}
