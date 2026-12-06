import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * `import files from "virtual:knowledge/<folder>"`: every JSON file of /knowledge/<folder> as one module,
 * `{ "<file>.json": contents }`, sorted by file name.
 *
 * Why not `import.meta.glob`: in dev, Vite serves each globbed file at its own address, which contains
 * its file name, and browser tracker blockers match file names. EasyPrivacy (Opera's tracker protection)
 * blocks "/pomegranate.js", so `/knowledge/wholefoods/pomegranate.json` was blocked and the whole page
 * failed to start (found 2026-12-05). One module per folder keeps file names out of addresses; builds
 * were never affected. Adding, changing or deleting a file reloads the page in dev.
 */
const PREFIX = "virtual:knowledge/";
const RESOLVED = `\0${PREFIX}`;
/** `import skills from "virtual:skills"`: every bundled skill as `{ "<id>": "<SKILL.md>" }` (Brain in the Android app). */
const SKILLS = "virtual:skills";

export function knowledgeFolders(root: string): Plugin {
  const dirOf = (folder: string) => path.join(root, "knowledge", folder);
  return {
    name: "knowledge-folders",
    resolveId(id) {
      return id.startsWith(PREFIX) || id === SKILLS ? `\0${id}` : undefined;
    },
    load(id) {
      if (id === `\0${SKILLS}`) {
        const dir = path.join(root, "skills");
        const skills: Record<string, string> = {};
        for (const name of fs.readdirSync(dir).sort()) {
          const file = path.join(dir, name, "SKILL.md");
          if (!fs.existsSync(file)) continue;
          this.addWatchFile(file);
          skills[name] = fs.readFileSync(file, "utf8");
        }
        return `export default ${JSON.stringify(skills)};`;
      }
      if (!id.startsWith(RESOLVED)) return undefined;
      const folder = id.slice(RESOLVED.length);
      if (!/^[a-z0-9-]+$/.test(folder)) throw new Error(`Unknown knowledge folder: ${folder}`);
      const dir = dirOf(folder);
      const files: Record<string, unknown> = {};
      for (const name of fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()) {
        const file = path.join(dir, name);
        this.addWatchFile(file);
        files[name] = JSON.parse(fs.readFileSync(file, "utf8"));
      }
      return `export default ${JSON.stringify(files)};`;
    },
    configureServer(server) {
      const knowledge = path.join(root, "knowledge");
      server.watcher.add(knowledge);
      const reload = (file: string) => {
        const rel = path.relative(knowledge, file);
        if (rel.startsWith("..") || !rel.endsWith(".json")) return;
        const folder = rel.split(path.sep)[0]!;
        const mod = server.moduleGraph.getModuleById(`${RESOLVED}${folder}`);
        if (!mod) return;
        server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", reload);
      server.watcher.on("change", reload);
      server.watcher.on("unlink", reload);
    },
  };
}
