import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../../..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
// The desktop and the Android app ship together under one version (one release holds both).
const versions = ["desktop", "mobile"].flatMap((app) => {
  const config = JSON.parse(fs.readFileSync(path.join(root, `apps/${app}/src-tauri/tauri.conf.json`), "utf8")) as { version: string };
  const cargo = fs.readFileSync(path.join(root, `apps/${app}/src-tauri/Cargo.toml`), "utf8");
  return [
    [`apps/${app} tauri.conf.json`, config.version],
    [`apps/${app} Cargo.toml`, /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1]],
  ] as const;
});
const wrong = versions.filter(([, v]) => v !== pkg.version);
if (wrong.length) throw new Error(`Versions must match package.json (${pkg.version}): ${wrong.map(([f, v]) => `${f} has ${v}`).join(", ")}.`);
const tag = process.argv[2];
if (tag && tag !== `v${pkg.version}`) throw new Error(`Release tag ${tag} does not match v${pkg.version}.`);
console.log(`Desktop and Android version: ${pkg.version}${tag ? ` (${tag})` : ""}`);
