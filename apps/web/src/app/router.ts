import { useEffect, useState } from "react";

// Hash routing: works without server rewrites.

export type SettingsTab = "data" | "models" | "skills" | "mcp" | "appearance" | "about";
const TABS: readonly SettingsTab[] = ["data", "models", "skills", "mcp", "appearance", "about"];

/** Optional blood-result filters; no filter shows the complete catalogue. */
export type ResultsFilter = "out" | "in" | "empty";

export type Route =
  | { name: "dashboard" }
  /** The blood tests dashboard. */
  | { name: "blood" }
  /** A summary of one blood test (the latest without a date). */
  | { name: "test-summary"; date?: string }
  /** A year of blood tests: the last 12 months, or a calendar year. */
  | { name: "period-summary"; year?: number }
  /** Body measurements; `add` opens the entry form. */
  /** Markers read together (iron with CRP, thyroid hormones…); without an id, the list. */
  | { name: "groups"; id?: string }
  | { name: "body" }
  /** Reading export files from watches, rings and phone apps. */
  | { name: "device-import" }
  /** ECG recordings and documents; with an id, one of them. `add` opens the form for a document. */
  | { name: "ecg"; id?: string; add?: true }
  | { name: "overview"; show?: ResultsFilter }
  | { name: "devices" }
  | { name: "report" }
  | { name: "add"; marker?: string; kind?: "body" }
  | { name: "marker"; id: string; section?: string }
  | { name: "data"; tab?: SettingsTab }
  | { name: "assistant"; ask?: string }
  | { name: "phenoage" }
  | { name: "import" }
  /** Supplements, food, medicines and routines. `add` opens the form (with this name); `marker` is pre-ticked to watch. */
  | { name: "habits"; add?: string; marker?: string; meal?: string; type?: "supplement" | "diet" | "medication" | "lifestyle" }
  | { name: "lifestyle" }
  | { name: "lifestyle-item"; id: string }
  | { name: "wholefoods" }
  | { name: "wholefood"; id: string }
  | { name: "experiment"; id: string }
  | { name: "supplements"; kind?: "vitamin" | "mineral" | "supplement" }
  | { name: "nutrient"; id: string }
  | { name: "plans" }
  /** "Try one change": pick a result, choose a change, plan its before and after tests. */
  | { name: "try"; marker?: string }
  | { name: "plan"; id: string }
  | { name: "meals"; section?: string }
  | { name: "intake" }
  | { name: "meal"; id: string }
  | { name: "example-meal"; id: string }
  | { name: "setup" }
  | { name: "profiles" }
  | { name: "not-found" };

export function parseHash(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(query);
  if (parts.length === 0) return { name: "dashboard" };
  if (parts[0] === "results" && parts.length === 1) {
    const show = params.get("show");
    return show === "out" || show === "in" || show === "empty" ? { name: "overview", show } : { name: "overview" };
  }
  // Devices was a "coming soon" page at #/soon/devices; old links still open it.
  if (parts[0] === "report" && parts.length === 1) return { name: "report" };
  if ((parts[0] === "devices" && parts.length === 1) || (parts[0] === "soon" && parts[1] === "devices" && parts.length === 2)) return { name: "devices" };
  if (parts[0] === "blood" && parts.length === 1) return { name: "blood" };
  if (parts[0] === "blood" && parts[1] === "together" && parts.length === 2) return { name: "groups" };
  if (parts[0] === "blood" && parts[1] === "together" && parts[2] && /^[a-z0-9_]+$/.test(parts[2]) && parts.length === 3)
    return { name: "groups", id: parts[2] };
  if (parts[0] === "blood" && parts[1] === "summary" && parts[2] === "year" && parts.length === 3) {
    const year = Number(params.get("year"));
    return Number.isInteger(year) && year >= 1900 && year <= 2999 ? { name: "period-summary", year } : { name: "period-summary" };
  }
  if (parts[0] === "blood" && parts[1] === "summary" && parts.length === 2) {
    const date = params.get("date");
    return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { name: "test-summary", date } : { name: "test-summary" };
  }
  if (parts[0] === "ecg" && parts.length === 1) return params.has("add") ? { name: "ecg", add: true } : { name: "ecg" };
  if (parts[0] === "ecg" && parts[1] && parts.length === 2) return { name: "ecg", id: parts[1] };
  if (parts[0] === "body" && parts[1] === "import" && parts.length === 2) return { name: "device-import" };
  if ((parts[0] === "body" && parts.length === 1) || (parts[0] === "soon" && parts[1] === "body" && parts.length === 2))
    return params.has("add") ? { name: "add", kind: "body" } : { name: "body" };
  if (parts[0] === "add" && parts.length === 1) {
    const marker = params.get("marker");
    if (params.get("type") === "body") return { name: "add", kind: "body" };
    return marker ? { name: "add", marker } : { name: "add" };
  }
  if (parts[0] === "marker" && parts[1] && parts.length === 2) {
    const section = params.get("section");
    return section && /^[a-z-]{1,40}$/.test(section) ? { name: "marker", id: parts[1], section } : { name: "marker", id: parts[1] };
  }
  if ((parts[0] === "data" || parts[0] === "settings") && parts.length === 1) {
    const tab = params.get("tab");
    return tab && (TABS as readonly string[]).includes(tab) ? { name: "data", tab: tab as SettingsTab } : { name: "data" };
  }
  if (parts[0] === "assistant" && parts.length === 1) {
    const ask = params.get("ask");
    return ask ? { name: "assistant", ask } : { name: "assistant" };
  }
  if (parts[0] === "biological-age" && parts.length === 1) return { name: "phenoage" };
  if (parts[0] === "setup" && parts.length === 1) return { name: "setup" };
  if (parts[0] === "profiles" && parts.length === 1) return { name: "profiles" };
  if (parts[0] === "import" && parts.length === 1) return { name: "import" };
  if ((parts[0] === "habits" || parts[0] === "experiments" || parts[0] === "log") && parts.length === 1) {
    // Old addresses: the log (?add=) and the experiments list both became Habits.
    const add = params.get("add");
    const marker = params.get("marker");
    const meal = params.get("meal");
    const type = params.get("type");
    const known = type === "supplement" || type === "diet" || type === "medication" || type === "lifestyle" ? type : undefined;
    return { name: "habits", ...(add !== null ? { add } : {}), ...(marker ? { marker } : {}), ...(meal ? { meal } : {}), ...(known ? { type: known } : {}) };
  }
  if (parts[0] === "experiments" && parts[1] === "new" && parts.length === 2) {
    const marker = params.get("marker");
    return { name: "habits", add: params.get("change") ?? "", ...(marker ? { marker } : {}) };
  }
  if (parts[0] === "experiment" && parts[1] && parts.length === 2) return { name: "experiment", id: parts[1] };
  if (parts[0] === "foods" && parts.length === 1) return { name: "wholefoods" };
  if (parts[0] === "foods" && parts[1] && parts.length === 2) return { name: "wholefood", id: parts[1] };
  if (parts[0] === "lifestyle" && parts.length === 1) return { name: "lifestyle" };
  if (parts[0] === "lifestyle" && parts[1] && parts.length === 2) return { name: "lifestyle-item", id: parts[1] };
  if (parts[0] === "supplements" && parts.length === 1) {
    const kind = params.get("kind");
    return kind === "vitamin" || kind === "mineral" || kind === "supplement" ? { name: "supplements", kind } : { name: "supplements" };
  }
  if (parts[0] === "supplements" && parts[1] && parts.length === 2) return { name: "nutrient", id: parts[1] };
  if (parts[0] === "try" && parts.length === 1) {
    const marker = params.get("marker");
    return marker && /^[a-z0-9_]{1,40}$/.test(marker) ? { name: "try", marker } : { name: "try" };
  }
  if (parts[0] === "protocols" && parts.length === 1) return { name: "plans" };
  if (parts[0] === "protocols" && parts[1] && parts.length === 2) return { name: "plan", id: parts[1] };
  if (parts[0] === "intake" && parts.length === 1) return { name: "intake" };
  if (parts[0] === "meals" && parts.length === 1) {
    const section = params.get("section");
    return section && /^[a-z-]{1,40}$/.test(section) ? { name: "meals", section } : { name: "meals" };
  }
  if (parts[0] === "meals" && parts[1] === "example" && parts[2] && parts.length === 3) return { name: "example-meal", id: parts[2] };
  if (parts[0] === "meals" && parts[1] && parts.length === 2) return { name: "meal", id: parts[1] };
  return { name: "not-found" };
}

export function href(route: Route): string {
  switch (route.name) {
    case "setup":
      return "#/setup";
    case "profiles":
      return "#/profiles";
    case "dashboard":
      return "#/";
    case "overview":
      return route.show ? `#/results?show=${route.show}` : "#/results";
    case "devices":
      return "#/devices";
    case "report":
      return "#/report";
    case "blood":
      return "#/blood";
    case "groups":
      return route.id ? `#/blood/together/${route.id}` : "#/blood/together";
    case "test-summary":
      return route.date ? `#/blood/summary?date=${route.date}` : "#/blood/summary";
    case "period-summary":
      return route.year ? `#/blood/summary/year?year=${route.year}` : "#/blood/summary/year";
    case "body":
      return "#/body";
    case "ecg":
      return route.id ? `#/ecg/${encodeURIComponent(route.id)}` : route.add ? "#/ecg?add=1" : "#/ecg";
    case "device-import":
      return "#/body/import";
    case "add":
      return route.kind === "body" ? "#/add?type=body" : route.marker ? `#/add?marker=${encodeURIComponent(route.marker)}` : "#/add";
    case "marker":
      return `#/marker/${encodeURIComponent(route.id)}${route.section ? `?section=${route.section}` : ""}`;
    case "data":
      return route.tab ? `#/settings?tab=${route.tab}` : "#/settings";
    case "assistant":
      return route.ask ? `#/assistant?ask=${encodeURIComponent(route.ask)}` : "#/assistant";
    case "phenoage":
      return "#/biological-age";
    case "import":
      return "#/import";
    case "habits": {
      const q = new URLSearchParams();
      if (route.add !== undefined) q.set("add", route.add);
      if (route.marker) q.set("marker", route.marker);
      if (route.meal) q.set("meal", route.meal);
      if (route.type) q.set("type", route.type);
      const qs = q.toString();
      return qs ? `#/habits?${qs}` : "#/habits";
    }
    case "experiment":
      return `#/experiment/${encodeURIComponent(route.id)}`;
    case "supplements":
      return route.kind ? `#/supplements?kind=${route.kind}` : "#/supplements";
    case "nutrient":
      return `#/supplements/${encodeURIComponent(route.id)}`;
    case "wholefoods":
      return "#/foods";
    case "wholefood":
      return `#/foods/${encodeURIComponent(route.id)}`;
    case "lifestyle":
      return "#/lifestyle";
    case "lifestyle-item":
      return `#/lifestyle/${encodeURIComponent(route.id)}`;
    case "try":
      return route.marker ? `#/try?marker=${encodeURIComponent(route.marker)}` : "#/try";
    case "plans":
      return "#/protocols";
    case "plan":
      return `#/protocols/${encodeURIComponent(route.id)}`;
    case "meals":
      return route.section ? `#/meals?section=${route.section}` : "#/meals";
    case "intake":
      return "#/intake";
    case "meal":
      return `#/meals/${encodeURIComponent(route.id)}`;
    case "example-meal":
      return `#/meals/example/${encodeURIComponent(route.id)}`;
    case "not-found":
      return "#/";
  }
}

export function navigate(route: Route): void {
  window.location.hash = href(route);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
