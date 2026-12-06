// Brain's answers as AI SDK UI message chunks: text as it arrives, each tool call as a dynamic tool with its
// result, a transient status line, the study IDs a tool actually returned (data-studies), and at the end the
// verified reply (data-reply), the same envelope the JSON API returns. Shared by the local server
// (apps/server/uistream.ts writes them as server-sent events) and the Android app.
import type { UIMessageChunk } from "ai";
import type { BrainEvent } from "./events";

/** Turns Brain events into chunks, in order, with text blocks opened and closed around tools. */
export class TurnChunks {
  private textId: string | null = null;
  private n = 0;
  constructor(private readonly emit: (chunk: UIMessageChunk) => void) {}

  start(messageId: string): void {
    this.emit({ type: "start", messageId });
    this.emit({ type: "start-step" });
  }

  private endText(): void {
    if (!this.textId) return;
    this.emit({ type: "text-end", id: this.textId });
    this.textId = null;
  }

  event(e: BrainEvent): void {
    switch (e.kind) {
      case "text":
        if (!e.text) return;
        if (!this.textId) {
          this.textId = `t${++this.n}`;
          this.emit({ type: "text-start", id: this.textId });
        }
        this.emit({ type: "text-delta", id: this.textId, delta: e.text });
        return;
      case "tool":
        this.endText();
        this.emit({
          type: "tool-input-available",
          toolCallId: e.id,
          toolName: e.name,
          input: { tool: e.tool, ...(e.server ? { server: e.server } : {}), input: e.input },
          dynamic: true,
        });
        return;
      case "tool_result":
        if (e.ok)
          this.emit({ type: "tool-output-available", toolCallId: e.id, output: { ok: true, ...(e.critical ? { critical: true } : {}) }, dynamic: true });
        else this.emit({ type: "tool-output-error", toolCallId: e.id, errorText: "The tool didn't return a usable result.", dynamic: true });
        if (e.studyIds.length) this.emit({ type: "data-studies", data: { ids: e.studyIds } } as UIMessageChunk);
        return;
      case "status":
        this.emit({ type: "data-status", data: { text: e.text }, transient: true } as UIMessageChunk);
        return;
    }
  }

  /** The final, verified reply (or its error), then the end of the message. */
  finish(reply: unknown): void {
    this.endText();
    this.emit({ type: "data-reply", data: reply } as UIMessageChunk);
    this.emit({ type: "finish-step" });
    this.emit({ type: "finish" });
  }
}
