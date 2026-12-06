/**
 * Puts Bun and eve's built runtime into the Android app, so Brain's eve fallback runs on the phone when no
 * desktop is connected (the user's request, 2026-12-05). Run by `android.ts` before every build.
 *
 * Bun has no Android build, but its Alpine Linux (musl) build runs on Android when started with musl's own
 * loader (tested on the user's phone, Android 15). It needs three libraries, taken from Alpine's packages.
 * Everything is downloaded once at pinned versions, checked against SHA-256 sums, and kept in a gitignored
 * cache; nothing here is committed. Android only unpacks files named lib*.so, so the files are renamed, and
 * the names Bun and libstdc++ look for are changed inside them to match (same length, nothing else).
 *
 * Developer network calls (CLAUDE.md): github.com/oven-sh/bun releases and dl-cdn.alpinelinux.org.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { zipEntries } from "@bt/shared/core/importers/zipRead";
import { zipStore } from "@bt/shared/core/zipStore";

const ROOT = path.join(import.meta.dirname, "..", "..", "..");
const CACHE = path.join(import.meta.dirname, "..", ".cache", "eve-runtime");
const PLUGIN = path.join(import.meta.dirname, "..", "plugins", "ai-access", "android", "src", "main");
const LIBS = path.join(PLUGIN, "jniLibs", "arm64-v8a");
const ASSETS = path.join(PLUGIN, "assets");

const BUN = "1.4.4";
const ALPINE = "https://dl-cdn.alpinelinux.org/alpine/v3.22/main/aarch64/";
const DOWNLOADS = {
  bun: {
    url: `https://github.com/oven-sh/bun/releases/download/bun-v${BUN}/bun-linux-aarch64-musl.zip`,
    sha256: "57f01b02ac7113c61c935f28f38c2eab849e3c970dab21f8b640a87b1ef65009",
  },
  musl: { url: `${ALPINE}musl-1.2.5-r13.apk`, sha256: "d616c430bcbe0bf452b7f6ea2669f2cad14e85644a7599f4f495115d021742ef" },
  libstdcxx: { url: `${ALPINE}libstdc%2B%2B-14.2.0-r6.apk`, sha256: "0d2f054057a4f932e985a129eccb79908b40964185139a0a609aed3032aba064" },
  libgcc: { url: `${ALPINE}libgcc-14.2.0-r6.apk`, sha256: "ba1835eec3ad8a120efd3d5020e561d53553a0513763a08f509e3ce6d4baa9ca" },
} as const;

async function download(name: keyof typeof DOWNLOADS): Promise<Buffer> {
  const { url, sha256 } = DOWNLOADS[name];
  const file = path.join(CACHE, `${name}-${sha256.slice(0, 12)}`);
  let data = fs.existsSync(file) ? fs.readFileSync(file) : undefined;
  if (!data) {
    console.log(`Downloading ${url}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    data = Buffer.from(await r.arrayBuffer());
  }
  const got = createHash("sha256").update(data).digest("hex");
  if (got !== sha256) throw new Error(`${name}: SHA-256 is ${got}, expected ${sha256}. Not used.`);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, data);
  return data;
}

/** One file from an Alpine package (gzip-compressed tar streams, one after another). */
function fromApk(apk: Buffer, wanted: string): Buffer {
  const tar = gunzipSync(apk);
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    if (!name) {
      at += 512;
      continue;
    }
    const size = Number.parseInt(header.subarray(124, 136).toString("utf8").replace(/\0.*$/s, "").trim() || "0", 8);
    const type = String.fromCharCode(header[156]!);
    if (name === wanted && (type === "0" || type === "\0")) return Buffer.from(tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${wanted} isn't in the package.`);
}

/** Replaces a NUL-terminated name with another no longer than it (padded with NULs). */
function rename(data: Buffer, from: string, to: string): Buffer {
  if (to.length > from.length) throw new Error(`${to} is longer than ${from}.`);
  const needle = Buffer.from(`\0${from}\0`);
  const replacement = Buffer.alloc(needle.length);
  Buffer.from(`\0${to}`).copy(replacement);
  let n = 0;
  for (let i = data.indexOf(needle); i >= 0; i = data.indexOf(needle, i + 1)) {
    replacement.copy(data, i);
    n++;
  }
  if (n === 0) throw new Error(`${from} not found.`);
  return data;
}

async function main(): Promise<void> {
  const eveOutput = path.join(ROOT, "apps", "eve", ".output");
  if (!fs.existsSync(path.join(eveOutput, "launch.mjs"))) throw new Error("eve isn't built. Run `bun run eve:build` first.");

  const bunZip = await download("bun");
  const entries = await zipEntries(new Blob([new Uint8Array(bunZip)]));
  const bunEntry = entries.find((e) => e.name.endsWith("/bun"));
  if (!bunEntry) throw new Error("bun isn't in the zip.");
  const bun = Buffer.from(await new Response(bunEntry.stream()).arrayBuffer());
  const musl = fromApk(await download("musl"), "lib/ld-musl-aarch64.so.1");
  const stdcxx = fromApk(await download("libstdcxx"), "usr/lib/libstdc++.so.6.0.33");
  const gcc = fromApk(await download("libgcc"), "usr/lib/libgcc_s.so.1");

  fs.mkdirSync(LIBS, { recursive: true });
  fs.writeFileSync(path.join(LIBS, "libbtbun.so"), rename(bun, "libstdc++.so.6", "libbtstdcxx.so"));
  // musl reads /etc/resolv.conf, which Android doesn't have: this copy reads ./resolv.conf instead, written by the
  // app with the phone's own DNS servers where a program needs the internet (research servers, their install).
  fs.writeFileSync(path.join(LIBS, "libbtmusl.so"), rename(musl, "/etc/resolv.conf", "./resolv.conf"));
  fs.writeFileSync(path.join(LIBS, "libbtstdcxx.so"), rename(rename(stdcxx, "libstdc++.so.6", "libbtstdcxx.so"), "libgcc_s.so.1", "libbtgcc.so"));
  fs.writeFileSync(path.join(LIBS, "libbtgcc.so"), rename(gcc, "libgcc_s.so.1", "libbtgcc.so"));

  // eve's built runtime, as one stored zip; the app unpacks it when its version changes.
  const files: { name: string; data: Uint8Array }[] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, `${rel}${e.name}/`);
      else files.push({ name: `${rel}${e.name}`, data: new Uint8Array(fs.readFileSync(full)) });
    }
  };
  walk(eveOutput, ".output/");
  const zip = zipStore(files);
  const version = createHash("sha256").update(zip).update(BUN).digest("hex").slice(0, 16);
  fs.mkdirSync(path.join(ASSETS, "eve-runtime"), { recursive: true });
  fs.writeFileSync(path.join(ASSETS, "eve-runtime", "eve.zip"), zip);
  fs.writeFileSync(path.join(ASSETS, "eve-runtime", "version.txt"), version);
  fs.writeFileSync(
    path.join(ASSETS, "eve-runtime", "NOTICE.txt"),
    [
      "Brain's eve fallback runs these programs on this phone:",
      `- Bun ${BUN} (https://bun.sh), MIT licence; it includes JavaScriptCore (LGPL-2.1) and other parts listed at https://github.com/oven-sh/bun/blob/main/LICENSE.md`,
      "- eve 1.6.0 (https://github.com/vercel/eve), Apache License 2.0",
      "- musl 1.2.5 (https://musl.libc.org), MIT licence",
      "- libstdc++ and libgcc from GCC 14.2.0 (Alpine Linux packages), GPL-3.0 with the GCC Runtime Library Exception 3.1",
      "",
    ].join("\n"),
  );
  console.log(`eve runtime ready (${version}): ${(bun.length / 1e6).toFixed(0)} MB Bun, ${(zip.length / 1e6).toFixed(1)} MB eve.`);
}

await main();
