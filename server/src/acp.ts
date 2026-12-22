import { LineProcess, type Program } from "./lines.ts";

/** Small JSON-RPC 2.0 client for an `fx acp` process. */
export class AcpConn {
  private lines: LineProcess;
  private nextId = 1;
  onNotification?: (method: string, params: any) => void;
  onRequest?: (method: string, params: any, id: number) => void;
  onExit?: () => void;
  onLog?: (line: string) => void;

  constructor(program: Program) {
    this.lines = new LineProcess("fx acp", program);
    this.lines.onLog = (line) => this.onLog?.(line);
    this.lines.onExit = () => this.onExit?.();
    this.lines.onMessage = (msg) => this.take(msg);
  }

  get exited(): boolean {
    return this.lines.exited;
  }

  request(method: string, params?: unknown, timeoutMs = 0): Promise<any> {
    const id = this.nextId++;
    return this.lines.ask(id, { jsonrpc: "2.0", id, method, params: params ?? {} }, method, timeoutMs);
  }

  notify(method: string, params?: unknown): void {
    this.lines.send({ jsonrpc: "2.0", method, params: params ?? {} });
  }

  respond(id: number, result: unknown): void {
    this.lines.send({ jsonrpc: "2.0", id, result });
  }

  respondError(id: number, code: number, message: string): void {
    this.lines.send({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private take(msg: any): void {
    if (typeof msg.method === "string") {
      if (msg.id === undefined) return this.onNotification?.(msg.method, msg.params ?? {});
      try {
        this.onRequest?.(msg.method, msg.params ?? {}, msg.id);
      } catch (err) {
        this.respondError(msg.id, -32603, "client handler failed: " + String((err as Error).message || err));
      }
      return;
    }
    if (msg.id === undefined || !("result" in msg || "error" in msg)) return;
    if (!msg.error) return this.lines.settle(msg.id, null, msg.result);
    // fx puts the real reason in `data` when the message is only "Internal error".
    const data = msg.error.data;
    const why = typeof data === "string" ? data : data?.details ?? data?.message;
    const text = String(msg.error.message || "JSON-RPC error") + (typeof why === "string" ? ": " + why : "");
    this.lines.settle(msg.id, Object.assign(new Error(text), { code: msg.error.code }));
  }

  close(): Promise<void> {
    return this.lines.close();
  }
}