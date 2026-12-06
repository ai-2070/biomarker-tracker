// The research servers' tools (MCP), shared by the local server (apps/server/mcp.ts) and the Android app
// (apps/web/src/app/phoneBrain/mcp.ts), which start the servers each in their own way.
import { asSchema, type ToolSet, tool } from "ai";
import { z } from "zod";

/**
 * The servers' tools behind two tools: one lists a server's tools, one calls one of them. Together the
 * ready-made servers have well over 100 tools; sending them all with every question would cost a lot,
 * confuse smaller models and break providers that cap the number of tools (OpenAI: 128).
 */
export function researchTools(byServer: Map<string, ToolSet>): ToolSet {
  const serverIds = [...byServer.keys()];
  return {
    research_tools: tool({
      // The ids are in the system prompt's server list; keeping them out of the description keeps the tool
      // definitions the same while servers start or fail (prompt cache).
      description:
        "List the tools of one connected research server (ids are in the research server list), with what each needs. Call this before use_research_tool.",
      inputSchema: z.object({ server: z.string().describe("Server id") }),
      execute: async ({ server }) => {
        const set = byServer.get(server);
        if (!set) return { error: `No server called "${server}". Connected: ${serverIds.join(", ")}.` };
        const tools = [];
        for (const [name, t] of Object.entries(set)) {
          tools.push({
            name,
            description: typeof t.description === "string" ? t.description.slice(0, 400) : "",
            input: await asSchema(t.inputSchema).jsonSchema,
          });
        }
        return { server, tools };
      },
    }),
    use_research_tool: tool({
      description: "Call one tool of a connected research server, with the input its research_tools entry describes.",
      inputSchema: z.object({
        server: z.string().describe("Server id"),
        tool: z.string().describe("Tool name from research_tools"),
        input: z.record(z.string(), z.unknown()).describe("The tool's input").default({}),
      }),
      execute: async ({ server, tool: name, input }, options) => {
        const t = byServer.get(server)?.[name];
        if (!t?.execute) return { error: `No tool "${name}" on "${server}". Call research_tools first.` };
        return (await t.execute(input, options)) as unknown;
      },
    }),
  };
}
