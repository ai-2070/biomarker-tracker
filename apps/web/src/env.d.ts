/** The app version from package.json, set by Vite at build time (apps/web/vite.config.ts). */
declare const __APP_VERSION__: string;

/** Every JSON file of /knowledge/<folder>, by file name (apps/web/knowledgeFolders.ts). */
declare module "virtual:knowledge/*" {
  const files: Record<string, unknown>;
  export default files;
}

/** Every bundled skill's SKILL.md, by skill id (apps/web/knowledgeFolders.ts). */
declare module "virtual:skills" {
  const skills: Record<string, string>;
  export default skills;
}
