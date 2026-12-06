// One question's tools, called from outside the built-in loop (agent programs over MCP, eve over its
// bridge): every call is recorded as a step, and the study IDs tools return are the only ones the answer
// may cite. Shared by the local server (apps/server/bridge.ts) and the Android app's eve fallback.
import { asSchema, type ToolSet } from "ai";
import { type OnEvent, toolFinished, toolStarted } from "./events";
import { studyIdsFromTool, type ToolStep, toolStep, validateToolResult } from "./steps";

export interface ToolRun {
  tools: ToolSet;
  steps: ToolStep[];
  ids: Set<string>;
  /** Tool calls as they happen (the streamed answer). */
  onEvent?: OnEvent;
}

export interface ToolInfo {
  name: string;
  description: string;
  inputSchema: { type: "object"; [key: string]: unknown };
}

export function newToolRun(tools: ToolSet, onEvent?: OnEvent): ToolRun {
  return { tools, steps: [], ids: new Set(), ...(onEvent ? { onEvent } : {}) };
}

/** Each tool's name, description and input schema (JSON Schema), in the set's order. */
export async function toolInfo(tools: ToolSet): Promise<ToolInfo[]> {
  const out: ToolInfo[] = [];
  for (const [name, t] of Object.entries(tools)) {
    const schema = (await asSchema(t.inputSchema).jsonSchema) as Record<string, unknown>;
    out.push({ name, description: typeof t.description === "string" ? t.description : "", inputSchema: { ...schema, type: "object" } });
  }
  return out;
}

/** Runs one tool for a run and records it. */
export async function callTool(run: ToolRun, name: string, input: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const t = run.tools[name];
  if (!t?.execute) return { text: `No tool called ${name}.`, isError: true };
  const step = toolStep(name, input);
  run.steps.push(step);
  const callId = crypto.randomUUID();
  run.onEvent?.(toolStarted(callId, name, input));
  try {
    const output: unknown = await t.execute(input, { toolCallId: callId, messages: [] } as unknown as Parameters<NonNullable<typeof t.execute>>[1]);
    validateToolResult(step, output);
    if (step.server === undefined && ["propose_habit", "propose_protocol", "propose_meal"].includes(name)) step.output = output;
    for (const id of studyIdsFromTool(name, output)) run.ids.add(id);
    run.onEvent?.(toolFinished(callId, name, input, output));
    return { text: typeof output === "string" ? output : JSON.stringify(output), isError: !step.success };
  } catch (e) {
    step.success = false;
    run.onEvent?.(toolFinished(callId, name, input, undefined, true));
    return { text: e instanceof Error ? e.message : String(e), isError: true };
  }
}
