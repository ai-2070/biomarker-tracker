// The knowledge base, read from disk once (the page bundles the same files with Vite). The lookups live in
// packages/shared/src/brain/knowledge.ts, shared with the Android app; this registers the files on disk.
import fs from "node:fs";
import path from "node:path";
import { setKnowledgeSource } from "@bt/shared/brain/knowledge";
import { ROOT } from "./store";

const dir = (...parts: string[]) => path.join(ROOT, "knowledge", ...parts);

setKnowledgeSource({
  folder(name) {
    const d = dir(name);
    if (!fs.existsSync(d)) return [];
    return fs
      .readdirSync(d)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) as unknown);
  },
  file(name) {
    const f = dir(...name.split("/"));
    return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as unknown) : undefined;
  },
});

export * from "@bt/shared/brain/knowledge";
