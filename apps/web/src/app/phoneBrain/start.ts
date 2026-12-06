// In the Android app, the page's calls to /api (the local server's address on the computer) are answered in
// the page itself (handler.ts, loaded on first use), so Settings, Brain's window and its streamed answers
// work as they are. Requests to eve running on this phone go through the native side, which adds eve's
// token. Other addresses are fetched as usual.
import { inAndroidApp } from "../platform";
import { evePort } from "./eveRoute";
import { nativeFetch } from "./native";

export function answerApiInPage(): void {
  if (!inAndroidApp()) return;
  const original = window.fetch.bind(window);
  const toEve = nativeFetch("eve");
  let handler: Promise<typeof import("./handler")> | undefined;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (evePort && url.hostname === "127.0.0.1" && url.port === String(evePort)) return toEve(input, init);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return original(input, init);
    handler ??= import("./handler");
    return (await handler).handle(new Request(input, init));
  };
}
