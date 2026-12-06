// The Android app's stand-in for the local server's API, run in the page: tRPC calls go to the shared router
// with the phone's services (services.ts), questions to Brain (assistant.ts). Loaded on the first /api call.
import { appRouter } from "@bt/shared/api/router";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { assistantResponse } from "./assistant";
import { phoneServices, refreshKeys } from "./services";

export async function handle(request: Request): Promise<Response> {
  // Which keys are saved is read from the keystore on every request: a sign-in or a key saved elsewhere
  // (OpenRouter's sign-in saves natively) counts at once.
  await refreshKeys().catch(() => {
    /* unreadable: the settings say a key is needed */
  });
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/trpc/")) {
    return fetchRequestHandler({ endpoint: "/api/trpc", req: request, router: appRouter, createContext: () => ({ services: phoneServices }) });
  }
  if (path === "/api/assistant" && request.method === "POST") return assistantResponse(request);
  return new Response(JSON.stringify({ error: "This works in the app on your computer." }), { status: 404, headers: { "content-type": "application/json" } });
}
