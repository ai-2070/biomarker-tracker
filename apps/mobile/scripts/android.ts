/**
 * Runs `tauri android <args>` with the Android tools found on this computer, without changing the
 * computer's own settings: JAVA_HOME (Java 17 or newer), ANDROID_HOME and NDK_HOME. Set them yourself to
 * use other copies. Looks in the usual places: Android Studio's SDK folder and ~/Android/jdk-*.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = os.homedir();
const newest = (dir: string, prefix: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((d) => d.startsWith(prefix))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((d) => path.join(dir, d))
        .at(-1)
    : undefined;

const sdk =
  process.env.ANDROID_HOME ??
  [path.join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk"), path.join(home, "Library", "Android", "sdk"), path.join(home, "Android", "Sdk")].find((d) =>
    fs.existsSync(d),
  );
const java = process.env.JAVA_HOME && !/1\.8|jdk8/.test(process.env.JAVA_HOME) ? process.env.JAVA_HOME : newest(path.join(home, "Android"), "jdk-");
const ndk = process.env.NDK_HOME ?? (sdk ? newest(path.join(sdk, "ndk"), "") : undefined);

const missing = [!sdk && "the Android SDK (ANDROID_HOME)", !java && "Java 17 or newer (JAVA_HOME)", !ndk && "the Android NDK (NDK_HOME)"].filter(Boolean);
if (missing.length) {
  console.error(`Not found: ${missing.join(", ")}. See docs/mobile.md.`);
  process.exit(1);
}

const env = {
  ...process.env,
  ANDROID_HOME: sdk!,
  ANDROID_SDK_ROOT: sdk!,
  NDK_HOME: ndk!,
  JAVA_HOME: java!,
  PATH: [path.join(java!, "bin"), path.join(sdk!, "platform-tools"), process.env.PATH].join(path.delimiter),
};
// Brain's eve fallback on the phone: eve's built runtime and Bun go into the APK (scripts/eve-runtime.ts).
if (process.argv[2] === "build" || process.argv[2] === "dev") {
  const app = path.join(import.meta.dirname, "..");
  if (!fs.existsSync(path.join(app, "..", "eve", ".output", "launch.mjs"))) {
    const built = spawnSync("bun", ["run", "build"], { stdio: "inherit", cwd: path.join(app, "..", "eve"), shell: true });
    if (built.status !== 0) process.exit(built.status ?? 1);
  }
  const runtime = spawnSync("bun", [path.join(import.meta.dirname, "eve-runtime.ts")], { stdio: "inherit", shell: true });
  if (runtime.status !== 0) process.exit(runtime.status ?? 1);
}
const r = spawnSync("bunx", ["tauri", "android", ...process.argv.slice(2)], { stdio: "inherit", env, cwd: path.join(import.meta.dirname, ".."), shell: true });
process.exit(r.status ?? 1);
