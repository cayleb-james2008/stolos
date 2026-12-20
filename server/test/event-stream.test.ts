import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import type { Engine } from "../src/engine.ts";
import { MAX_SSE_BUFFERED_BYTES, openEventStream } from "../src/event-stream.ts";
import type { FleetEvent } from "../src/types.ts";

function stubEngine(): { engine: Engine; emit: (ev: FleetEvent) => void; listenerCount: () => number } {
  const listeners = new Set<(ev: FleetEvent) => void>();
  const engine = {
    subscribe(fn: (ev: FleetEvent) => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  } as unknown as Engine;
  return {
    engine,
    emit: (ev) => {
      for (const fn of [...listeners]) fn(ev);
    },
    listenerCount: () => listeners.size,
  };
}

async function listen(server: http.Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  return addr.port;
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

test("SSE closes a paused client when queued bytes hit the cap without hurting healthy clients", { timeout: 10000 }, async () => {
  const stub = stubEngine();
  const responses: http.ServerResponse[] = [];
  let maxQueued = 0;
  let destroyedByServer = false;
  const server = http.createServer((req, res) => {
    responses.push(res);
    const origWrite = res.write.bind(res);
    res.write = ((chunk: unknown, ...args: unknown[]) => {
      const out = (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
      maxQueued = Math.max(maxQueued, res.writableLength);
      return out;
    }) as typeof res.write;
    const origDestroy = res.destroy.bind(res);
    res.destroy = ((...args: unknown[]) => {
      destroyedByServer = true;
      return (origDestroy as (...a: unknown[]) => unknown)(...args);
    }) as typeof res.destroy;
    openEventStream(stub.engine, req, res);
  });
  const port = await listen(server);
  const slow = net.connect({ host: "127.0.0.1", port });
  const healthy = net.connect({ host: "127.0.0.1", port });
  try {
    slow.setEncoding("utf8");
    healthy.setEncoding("utf8");
    let slowText = "";
    let healthyText = "";
    let slowClosed = false;
    let healthyClosed = false;
    slow.on("close", () => {
      slowClosed = true;
    });
    healthy.on("close", () => {
      healthyClosed = true;
    });
    // Connect the slow client first and let it pause after hello, before the healthy client starts.
    const slowPaused = new Promise<void>((resolve, reject) => {
      slow.on("data", (chunk: string) => {
        slowText += chunk;
        if (slowText.includes("event: hello")) {
          slow.pause();
          resolve();
        }
      });
      slow.once("error", reject);
    });
    slow.write("GET /api/events HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n");
    await slowPaused;
    const healthyHello = new Promise<void>((resolve, reject) => {
      healthy.on("data", (chunk: string) => {
        healthyText += chunk;
        if (healthyText.includes("event: hello")) resolve();
      });
      healthy.once("error", reject);
    });
    healthy.write("GET /api/events HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n");
    await healthyHello;
    assert.equal(responses.length, 2, "both clients connected");
    assert.equal(stub.listenerCount(), 2, "both clients are subscribed after hello");

    // The healthy client keeps reading normally and must receive every event.
    for (let i = 0; i < 20; i++) {
      stub.emit({ seq: i + 1, at: Date.now(), sessionId: "ses_ok", type: "notice", data: { text: "healthy-" + i } });
    }
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error("healthy client missed events")), 3000);
      const check = () => {
        if ((healthyText.match(/event: fleet\ndata: /g) || []).length >= 20) {
          clearTimeout(deadline);
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };
      check();
    });
    assert.equal(healthyClosed, false, "healthy client stays open");
    assert.equal(stub.listenerCount(), 2, "healthy client remains subscribed");

    // The paused client stops reading; keep sending bursts until the server drops it at the cap.
    const payload = "x".repeat(32 * 1024);
    let seq = 100;
    for (let round = 0; round < 300 && !destroyedByServer; round++) {
      for (let i = 0; i < 10 && !destroyedByServer; i++) {
        stub.emit({ seq: ++seq, at: Date.now(), sessionId: "ses_slow", type: "notice", data: { payload } });
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(destroyedByServer, true, "slow client response is destroyed at the cap");
    assert.equal(stub.listenerCount(), 1, "slow client is unsubscribed, healthy client stays subscribed");
    assert.ok(maxQueued <= MAX_SSE_BUFFERED_BYTES, `queued bytes ${maxQueued} stayed within cap ${MAX_SSE_BUFFERED_BYTES}`);
    assert.equal(responses[0].destroyed || responses[0].socket?.destroyed, true, "slow server response/socket is destroyed");
    assert.equal(responses[1].destroyed, false, "healthy server response is not destroyed");
    // The server destroyed the paused client's response and socket; a paused client only processes
    // the close when it reads again, so the server-side handle is the reliable assertion here.
    assert.equal(responses[0].destroyed, true, "slow client response is closed");
    assert.equal(responses[0].socket?.destroyed, true, "slow client socket is closed");
    assert.equal(slowClosed, false, "paused client has not read the close yet");

    // Healthy client still works after the slow client was dropped.
    stub.emit({ seq: 9999, at: Date.now(), sessionId: "ses_ok", type: "notice", data: { text: "still-alive" } });
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error("healthy client missed final event")), 3000);
      const check = () => {
        if (healthyText.includes("still-alive")) {
          clearTimeout(deadline);
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };
      check();
    });
    assert.equal(healthyClosed, false, "healthy client is not dropped");
  } finally {
    slow.destroy();
    healthy.destroy();
    await closeServer(server);
  }
});
