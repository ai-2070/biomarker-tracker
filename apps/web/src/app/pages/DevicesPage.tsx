import androidQr from "../assets/android-apk-qr.svg?inline";
import { HealthConnectCard } from "../components/HealthConnectCard";
import { PhoneSyncIcon } from "../components/icons";
import { Card, cx, eyebrowStyles, LinkButton, PageTitle } from "../components/ui";
import { inAndroidApp } from "../platform";
import { href } from "../router";

/** The APK on GitHub Releases under a name that never changes, so the QR code (assets/android-apk-qr.svg) always works. */
export const ANDROID_APK_URL = "https://github.com/ai-2070/biomarker-tracker/releases/latest/download/biomarker-tracker-android.apk";

/**
 * Devices: the Android app (the user's request, 2026-12-05: a page that shows what it does, that it runs on
 * Android and reads Health Connect, with a QR code to download it). In the Android app itself it is the
 * Health Connect page. Pairing and sync with the computer come in a later update and are said to.
 */
export function DevicesPage() {
  if (inAndroidApp())
    return (
      <>
        <PageTitle sub="Reads what your watch, ring and phone apps write to Health Connect: only what you allow.">Health Connect</PageTitle>
        <HealthConnectCard />
      </>
    );

  return (
    <div className="flex flex-col gap-8">
      <PageTitle sub="The same app on your phone. It reads Health Connect, so your watch's sleep, heart and activity data sit next to your blood tests.">
        Biomarker Tracker for Android
      </PageTitle>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section title="Everything you have here, on your phone">
            <Points
              items={[
                ["Blood tests and body", "Your results, charts, ranges, test summaries and what moved between two tests."],
                ["Biological age", "PhenoAge, heart age and fitness age, with what moved them."],
                ["Habits, protocols and meals", "Tick off your day, follow your protocols, see what's in your meals."],
                ["Knowledge", "Foods, supplements and lifestyle research, with sources."],
                ["Profiles", "One for each person, kept on the phone, just like here."],
              ]}
            />
          </Section>

          <Section title="Works with Health Connect">
            <p className="text-ink-2">
              Health Connect is Android's own place for health data. Many watch, ring and fitness apps write to it, for example Samsung Health (Galaxy Watch),
              Fitbit, Garmin Connect, Oura and Withings. The app reads from there, one value a day, with the same rules as the import from files.
            </p>
            <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {[
                "Steps",
                "Sleep, with deep and REM sleep",
                "Heart rate",
                "Resting heart rate",
                "Heart rate variability (HRV)",
                "Blood oxygen",
                "Weight and body fat",
                "Blood pressure",
                "Blood glucose",
                "VO₂max",
                "Workouts",
              ].map((x) => (
                <li key={x} className="flex gap-2">
                  <span aria-hidden="true" className="text-accent">
                    ✓
                  </span>
                  {x}
                </li>
              ))}
            </ul>
            <p className="text-sm text-ink-2">
              What you get depends on what your apps write. Some don't share everything: Samsung Health, for one, shares no resting heart rate, HRV or active
              time. From what they do share, the app works out your <span className="font-medium text-ink">sleeping heart rate</span> and an{" "}
              <span className="font-medium text-ink">estimate of your active minutes</span>, and says so wherever they appear.
            </p>
          </Section>

          <Section title="Private, like the app here">
            <Points
              items={[
                ["Only what you allow", "Android asks for each kind of data. You can change it any time in Health Connect."],
                ["Read only", "The app never writes to Health Connect."],
                ["Stays on your phone", "No account, no cloud, no analytics."],
              ]}
            />
          </Section>

          <Section title="Coming in a later update">
            <Points
              items={[
                [
                  "Sync with this computer",
                  "Pair your phone and this computer once, then they keep each other up to date on your home network. Nothing goes through a server.",
                ],
                ["Brain on the phone", "Ask Brain from the phone, through this computer or a model you sign in to on the phone."],
              ]}
            />
          </Section>
        </div>

        <aside className="order-first flex flex-col gap-4 lg:sticky lg:top-6 lg:order-none lg:self-start">
          <Card className="flex flex-col items-center gap-3 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
              <PhoneSyncIcon width={24} height={24} />
            </span>
            <h2 className="font-serif text-2xl font-normal">Get the app</h2>
            <img src={androidQr} alt="QR code that opens the Android app's download on GitHub" width={180} height={180} className="rounded-lg bg-white p-2" />
            <p className="text-sm text-ink-2">Scan with your phone's camera.</p>
            <a href={ANDROID_APK_URL} className="text-sm text-accent underline underline-offset-2 break-all">
              Or open the download link
            </a>
          </Card>
          <Card className="flex flex-col gap-2">
            <h2 className={eyebrowStyles}>Installing</h2>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
              <li>Scan the code and download the app.</li>
              <li>Open the download. Android asks once to allow installing apps from your browser; allow it.</li>
              <li>Open Biomarker Tracker and connect Health Connect.</li>
            </ol>
            <p className="text-xs text-ink-2">
              Android 9 or newer. Health Connect is part of Android 14 and newer; on Android 9 to 13, install Google's Health Connect app first. The app is
              signed and comes from this project's GitHub page, not Google Play. For a new version, download it again: it installs over the old one and keeps
              your data.
            </p>
          </Card>
          <p className="px-1 text-sm text-ink-2">
            No Android phone? Export files from your watch or phone app work here too.{" "}
            <LinkButton variant="link" href={href({ name: "device-import" })}>
              Import from a device
            </LinkButton>
          </p>
        </aside>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-serif text-2xl font-normal">{title}</h2>
      {children}
    </Card>
  );
}

function Points({ items }: { items: [string, string][] }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map(([title, text]) => (
        <li key={title} className={cx("flex flex-col")}>
          <span className="font-medium">{title}</span>
          <span className="text-ink-2">{text}</span>
        </li>
      ))}
    </ul>
  );
}
