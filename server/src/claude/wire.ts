// The line to one `claude -p`: messages both ways, and questions both ways that are answered by id.
import { randomUUID } from "node:crypto";
import { LineProcess, type Program } from "../lines.ts";

type Content = { type: string; [key: string]: unknown };

/** Stolos' own blocks as Claude takes them. */
export const toContent = (blocks: any[]): Content[] =>
  blocks.map((b) => (b.type === "image" ? { type: "image", source: { type: "base64", media_type: b.mimeType, data: b.data } } : { type: "text", text: String(b.text) }));

export class ClaudeWire {
  private lines: LineProcess;
  onMessage: (msg: any) => void = () => {};
  /** Claude asks something, such as whether a command may run. */
  onAsked: (request: any) => Promise<unknown> = () => Promise.reject(new Error("Not available in Stolos"));
  onExit: () => void = () => {};
  onLog: (text: string) => void = () => {};

  constructor(program: Program) {
    this.lines = new LineProcess("Claude Code", program);
    this.lines.onLog = (text) => this.onLog(text);
    this.lines.onExit = () => this.onExit();
    this.lines.onMessage = (msg) => this.take(msg);
  }

  get exited(): boolean {
    return this.lines.exited;
  }

  ask(request: { subtype: string; [key: string]: unknown }, timeoutMs = 30_000): Promise<any> {
    const id = randomUUID();
    return this.lines.ask(id, { type: "control_request", request_id: id, request }, request.subtype, timeoutMs);
  }

  /** `next`: taken between two steps of the work that is under way. */
  say(id: string, content: Content[], priority?: "next"): boolean {
    return this.lines.send({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, session_id: "", uuid: id, ...(priority ? { priority } : {}) });
  }

  private take(msg: any): void {
    if (msg.type === "control_response") {
      const { request_id, subtype, error, response } = msg.response ?? {};
      return this.lines.settle(request_id, subtype === "error" ? new Error(String(error)) : null, response);
    }
    if (msg.type !== "control_request") return this.onMessage(msg);
    const answer = (response: object) => void this.lines.send({ type: "control_response", response: { request_id: msg.request_id, ...response } });
    this.onAsked(msg.request).then(
      (response) => answer({ subtype: "success", response }),
      (err) => answer({ subtype: "error", error: String((err as Error).message || err) }),
    );
  }

  close(): Promise<void> {
    return this.lines.close();
  }
}