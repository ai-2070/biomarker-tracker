// The desktop's fallback end to end with a stand-in for OpenRouter on 127.0.0.1 (no AI service is called):
// the chosen model fails, the fallback model answers, and every request carries zero-retention routing.
import http from "node:http";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ask } from "../../apps/server/assistant";
import { DATA, updateSecrets, updateSettings } from "../../apps/server/store";

const bodies: Record<string, unknown>[] = [];
let server: http.Server;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}") as Record<string, unknown>;
      bodies.push(body);
      if (body.model !== "good/model") {
        res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: `${String(body.model)} is not a valid model ID` } }));
        return;
      }
      const chunk = (delta: Record<string, unknown>, finish: string | null) =>
        `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 0, model: "good/model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`${chunk({ role: "assistant", content: "Hello from the fallback." }, null)}${chunk({}, "stop")}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  // No eve here (its end-to-end test runs elsewhere): the fallback uses the built-in loop.
  process.env.BT_EVE_ENTRY = path.join(DATA(), "no-eve", "launch.mjs");
  updateSecrets((s) => (s.keys.openrouter = "test-key"));
  updateSettings((s) => {
    s.providers.openrouter = { baseURL: base };
    s.assistant = { provider: "openrouter", model: "bad/model" };
    s.fallback = { on: true, model: "good/model" };
  });
});
afterAll(() => {
  server.close();
  delete process.env.BT_EVE_ENTRY;
});

it("answers with the fallback when the chosen model fails, and says so", async () => {
  const reply = await ask(
    [{ role: "user", content: "What does ferritin measure?" }],
    { measurements: [], protocols: [], experiments: [], profile: {} },
    { researchOnly: true },
  );
  expect(reply).toMatchObject({ ok: true, viaFallback: true });
  if (!reply.ok) return;
  expect(reply.text).toContain("Hello from the fallback.");
  expect(reply.note).toMatch(/^The chosen model didn't answer \(The model wasn't found.*\), so the fallback answered: .*good\/model/);
  expect(bodies.map((b) => b.model)).toEqual(["bad/model", "good/model"]);
  for (const b of bodies) expect(b.provider).toMatchObject({ zdr: true, data_collection: "deny" });
});

it("gives the chosen model's error when the fallback is off", async () => {
  updateSettings((s) => (s.fallback = { on: false, model: "good/model" }));
  const reply = await ask([{ role: "user", content: "Hi" }], { measurements: [], protocols: [], experiments: [], profile: {} }, { researchOnly: true });
  expect(reply.ok).toBe(false);
  expect(!reply.ok && reply.error).toMatch(/model wasn't found/);
  expect(!reply.ok && reply.error).not.toMatch(/fallback/);
});
