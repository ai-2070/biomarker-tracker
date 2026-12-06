// The Android app's model access (apps/mobile/plugins/ai-access): keys kept in the Android keystore, and a
// fetch whose requests the native side sends, adding the key itself. The page never holds a key, and the
// native side sends only to the providers' own addresses and the public research sources the app allows.

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
interface TauriChannel<T> {
  onmessage: (message: T) => void;
}
interface TauriCore {
  invoke: Invoke;
  Channel: new <T>() => TauriChannel<T>;
}
const core = (): TauriCore => {
  const c = (globalThis as { __TAURI__?: { core?: TauriCore } }).__TAURI__?.core;
  if (!c) throw new Error("This only works in the Android app.");
  return c;
};
const call = <T>(cmd: string, args?: Record<string, unknown>) => core().invoke<T>(`plugin:ai-access|${cmd}`, args);

/** Providers with a key saved on this phone (never the keys). */
export const savedKeys = async (): Promise<Set<string>> => new Set((await call<{ providers: string[] }>("keys")).providers);
/** Saves a key on this phone, or forgets it with null. */
export const saveKey = (provider: string, key: string | null) => call<{ ok: true }>("set_key", { provider, key });
/** Opens OpenRouter's sign-in in the browser; resolves once the key is saved on this phone. */
export const signInOpenRouter = () => call<{ ok: true }>("sign_in_openrouter");
export const cancelSignIn = () => call<{ ok: true }>("cancel_sign_in");

/** Where a request may go: a provider's own address (its key added natively) or a public research address. */
export type Target = "anthropic" | "openai" | "mistral" | "openrouter" | "public" | "eve";

type NativeEvent =
  | { type: "head"; status: number; headers: Record<string, string> }
  | { type: "data"; data: string }
  | { type: "end" }
  | { type: "error"; message: string };

const NULL_BODY = new Set([101, 204, 205, 304]);

function bytes(base64: string): Uint8Array {
  const s = atob(base64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const aborted = () => new DOMException("The request was stopped.", "AbortError");

/** A fetch for one target. The response streams as it arrives (Brain's answers are server-sent events). */
export function nativeFetch(target: Target): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const signal = init?.signal ?? request.signal;
    if (signal?.aborted) throw aborted();
    const headers: Record<string, string> = {};
    request.headers.forEach((value, name) => {
      headers[name] = value;
    });
    const body = request.method === "GET" || request.method === "HEAD" ? null : await request.text();
    const id = crypto.randomUUID();
    const { Channel } = core();

    return new Promise<Response>((resolve, reject) => {
      let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
      let headed = false;
      let done = false;
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
        cancel() {
          if (!done) void call("cancel", { id });
        },
      });
      const fail = (error: Error) => {
        if (done) return;
        done = true;
        if (headed) controller?.error(error);
        else reject(error);
      };
      const channel = new Channel<NativeEvent>();
      channel.onmessage = (e) => {
        if (done) return;
        switch (e.type) {
          case "head":
            headed = true;
            resolve(new Response(NULL_BODY.has(e.status) ? null : stream, { status: e.status, headers: e.headers }));
            return;
          case "data":
            controller?.enqueue(bytes(e.data));
            return;
          case "end":
            done = true;
            controller?.close();
            return;
          case "error":
            fail(e.message === "Stopped." ? aborted() : new TypeError(`fetch failed: ${e.message}`));
            return;
        }
      };
      signal?.addEventListener(
        "abort",
        () => {
          void call("cancel", { id });
          fail(aborted());
        },
        { once: true },
      );
      call("request", { id, target, url: request.url, method: request.method, headers, body, onEvent: channel }).catch((e: unknown) =>
        fail(new TypeError(`fetch failed: ${e instanceof Error ? e.message : String(e)}`)),
      );
    });
  }) as typeof fetch;
}
