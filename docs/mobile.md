# Android app

The user's request, 2026-12-05: an Android app that is fully the same as the desktop app, reads Health
Connect, can be downloaded from a QR code in the desktop program, and syncs with the desktop when both
are on the same network and paired. Android only for now; distributed as an APK on GitHub Releases, not
Google Play (the user's decisions, 2026-12-05).

## How it is built

- `apps/mobile/` (`@bt/mobile`) is a Tauri 2 app for Android around the same page as the desktop
  (`apps/web/dist`, built by `beforeBuildCommand`). Its own small Rust crate (`src-tauri/`), separate from
  the desktop shell, which starts the bundled Bun server, checks for updates and allows one instance: none
  of that exists on a phone (Bun doesn't run on Android).
- With no local server, the page runs as it does as a static copy: one profile in the phone's own storage
  (IndexedDB). Everything that is computed in `packages/shared/src/core` works the same; what needs the
  server (profile folders, Brain, MCP, report files) comes from the paired desktop (below).
- App id `io.github.ai2070.biomarkertracker` (permanent: Android identifies the app and its updates by it).
  Minimum Android 9 (API 28, what Health Connect supports); built against Android 16 (API 36).

## Building

Needs Java 17 or newer, the Android SDK (platform 36, build-tools 36.1) and NDK, and Rust's Android
targets (`rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`).
On this computer: Java in `~/Android/jdk-17…`, the SDK in `%LOCALAPPDATA%\Android\Sdk` (installed with the
command-line tools, 2026-12-05). `apps/mobile/scripts/android.ts` finds them and sets `JAVA_HOME`,
`ANDROID_HOME` and `NDK_HOME` only for its own commands, so the computer's settings are unchanged:

- `bun run --cwd apps/mobile android:build -- --debug --target aarch64`: a debug APK for 64-bit phones.
- `bun run --cwd apps/mobile android:dev`: runs on a connected phone or emulator.
- `src-tauri/gen/android` is generated once by `android:init` and then committed (it holds the manifest,
  the Health Connect plugin and the signing setup).

## Phases

1. **The app:** the same page on Android; a signed APK on GitHub Releases; the desktop shows a QR code to
   download it.
2. **Health Connect:** a Kotlin plugin (`androidx.health.connect:connect-client`) reads steps, sleep, heart
   rate, resting heart rate, HRV (RMSSD), blood oxygen, weight, body fat, blood pressure, blood glucose,
   VO₂max and exercise, after the person allows each type. One value per day per measurement with the same
   rules as the device import (`deviceFiles.ts`). Requires: a permission per data type in the manifest, the
   privacy rationale activity (`VIEW_PERMISSION_USAGE` + `HEALTH_PERMISSIONS` on Android 14+,
   `androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE` before), `READ_HEALTH_DATA_HISTORY` to read further
   back than 30 days, and `READ_HEALTH_DATA_IN_BACKGROUND` only if syncing while closed. Health Connect is
   part of Android 14+; on Android 9–13 the person installs Google's Health Connect app.
3. **Pairing and sync** (design below).
4. **Brain on the phone:** through the desktop when paired and on the same network (all models, local
   models, agent programs; keys stay on the desktop). Away from it: cloud models signed in on the phone
   (OpenRouter has a sign-in) or with keys entered on the phone, kept in Android's encrypted storage. Local
   models and agent programs need the desktop.

## Sync design (phase 3)

- **Opt-in on the desktop:** Settings → Phone. Off by default. When on, the local server also listens on
  the home network, with TLS and a certificate made on first use; every request needs a paired device's
  token. Changes CLAUDE.md principle 1 ("127.0.0.1 only"), with the user's request as the reason.
- **Pairing:** the desktop shows a QR code with its address(es), port, the certificate's fingerprint and a
  one-time code valid for a few minutes. The phone scans it, checks the certificate against the
  fingerprint (no trust on first use), and gets its own long-lived token. Paired phones are listed in
  Settings and can be removed (the token stops working).
- **What syncs:** the profiles the person chooses, both ways, whenever both are on the same network.
- **Merging:** every record keeps an id and a change time; the newest change wins per record, and a
  deletion is kept as a marker (tombstone) so it isn't brought back by the other side. Health Connect
  readings come from the phone; device files imported on the desktop come from the desktop.
- **Network list:** adds the paired desktop on the local network (phone ↔ desktop only, no third party).

## Done so far (2026-12-05)

- **Profiles on the phone** (`apps/web/src/app/phoneProfiles.ts`): the same operations as the server's
  profile folders (list, create, open, save parts, delete) in the phone's own storage, one record per
  profile holding its parts as JSON, ids in the desktop's style. The page uses them through `profileApi`
  (`profiles.ts`), so the profile switcher, Profiles page and setup work as on the desktop. Data saved
  in the first test build (browser mode) moves into a profile on first start. Folder-only features
  (kept files, zip backups, Show folder, loading a zip or folder) are hidden on the phone (`keepsFiles()`).
- **Health Connect** (`plugins/health-connect`, `packages/shared/src/core/importers/healthConnect.ts`,
  tested; `components/HealthConnectCard.tsx` on Import from a device): steps and average heart rate per
  day from Health Connect's own totals; sleep, resting heart rate, HRV, blood oxygen, weight, body fat,
  blood pressure, glucose, VO₂max and workouts as records. Samsung Health (the user's Galaxy Watch 7)
  writes no resting heart rate, HRV or active time to Health Connect, so (the user's choices):
  - **Sleeping heart rate** (`sleeping_hr`, a body measurement with a personal range): the average heart
    rate during each night's sleep sessions, weighed by readings, at least 10 readings; never saved as
    resting heart rate. Sources: Copenhagen Holter Study (PMID 23306958), N-of-1 night heart rate (PMID 36046637).
  - **Active minutes, estimated**: minutes in step intervals of 10 minutes or shorter at 100 steps a
    minute or faster (Tudor-Locke 2018, PMID 29858465) plus workouts, each minute once; raw steps for
    the last 120 days only. Days with only long step intervals and no workout get no estimate.
  - HRV can't be worked out: it needs beat-to-beat times, which Samsung doesn't share.
- **Phone layout** (the user's report): the page no longer sits under the status and navigation bars
  (`MainActivity.kt` pads the WebView; the strips follow the page's light or dark theme through
  `window.BTNative.setTheme`); larger back links (`backLinkStyles`); bottom tabs Dashboard, Blood,
  Body, Habits, More; "Ask Brain" floats above them; the logo and name open the menu.

## Brain on the phone (2026-12-05)

- **Models:** Anthropic, OpenAI, Mistral or OpenRouter, with a key pasted in Settings or (OpenRouter) by
  signing in. Keys are encrypted with a key kept in the Android keystore and never reach the page; the
  native side (`plugins/ai-access`) sends every model request itself, only to the providers' own addresses,
  and adds OpenRouter's zero-retention routing to every request. Computer-only choices (Claude Code, Codex,
  Hermes, OpenClaw, Ollama, LM Studio) say they need the computer, which is coming with pairing.
- **Same Brain:** the page answers its own `/api` calls (`apps/web/src/app/phoneBrain/`) with the shared
  router and Brain code in `packages/shared/src/brain/`.
- **eve fallback on the phone:** `scripts/eve-runtime.ts` puts Bun's Alpine (musl) build, musl's loader,
  libstdc++ and libgcc into the APK as `libbt*.so` (renamed inside so they find each other), and eve's built
  runtime as an asset. `EveHost.kt` unpacks eve, starts it on 127.0.0.1 with fresh tokens and serves eve's
  bridge, answered by the page. Tested on the user's phone (Android 15): eve ready inside the app in 1.8 s.
  Adds about 50 MB to the APK. eve runs only while the app does (it exits when its stdin closes).
- **Licences shipped with it:** Bun (MIT; includes JavaScriptCore, LGPL-2.1), eve (Apache-2.0), musl
  (MIT), libstdc++/libgcc (GPL-3.0 with the GCC Runtime Library Exception), listed in the APK's
  `assets/eve-runtime/NOTICE.txt`.

## Research servers on the phone (2026-12-06)

- The six ready-made MCP servers run on the phone. Tested on the user's phone: all six start and list their
  tools (PubMed 12, ClinicalTrials.gov 7, openFDA 14, BioMCP 43, terminologies 33, nutrition 46), and a
  Brain question used PubMed's search through the app.
- They are listed switched off; switching one on installs it with Bun (`bun install --ignore-scripts`, the
  pinned version) into `files/mcp/<id>` and starts it through musl's loader (`McpHost.kt`), not `bun x`,
  whose child process would bypass the loader. About 75–80 MB each.
- Bun's libraries read `./resolv.conf` (the loader is patched in `scripts/eve-runtime.ts`); the app writes
  the active network's DNS servers there. Android's Private DNS isn't used for these lookups.
- The nutrition server needs `sharp`, which can't detect Android's C library ("linuxnull"); its WebAssembly
  build (`@img/sharp-wasm32`, same version) is added after install.
- Optional keys (NCBI, openFDA, WHO) are kept in the Android keystore and added by the native side.

## Releases and the signing key (2026-12-06)

- The Android app and the desktop app share one version (`bun run desktop:check-version` checks both) and
  one GitHub release. The release workflow's `android` job builds the APK for 64-bit ARM, signs it and
  attaches it as `biomarker-tracker-android.apk` with a `.sha256` file. The Devices page's QR code points at
  `releases/latest/download/biomarker-tracker-android.apk`, so it always opens the newest.
- Signing: `app/build.gradle.kts` signs release builds when `gen/android/keystore.properties` (gitignored)
  exists: `storeFile`, `keyAlias` (`biomarker-tracker`) and `password`. The workflow writes it from the
  `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` secrets. Locally the key is
  `~/.tauri/biomarker-tracker-android.jks` (password in `biomarker-tracker-android.password`), next to the
  desktop update key. Certificate SHA-256: `99:C3:FF:72:81:A0:B1:63:D2:67:F9:69:A4:D5:34:50:9D:10:B9:98:4B:03:B0:A8:FC:BF:33:F4:11:0E:DF:B2`.
- **Never lose the key.** Android installs an update only when it is signed with the same key; without it,
  people would have to uninstall the app (and lose its data) to update.
- Debug builds are signed with Android's debug key, so a phone with a debug build has to uninstall it
  (back up first) before installing a release APK.
