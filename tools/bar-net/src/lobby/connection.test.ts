import assert from "node:assert/strict";
import { test } from "node:test";
import { LineQueue } from "./link.ts";

test("lines split across chunks come out whole and in order", async () => {
  const queue = new LineQueue();
  const first = queue.next();
  queue.push("PO");
  queue.push("NG\nACC");
  queue.push("EPTED x\n");
  assert.equal(await first, "PONG");
  assert.equal(await queue.next(), "ACCEPTED x");
});

test("a closed queue gives undefined after its lines", async () => {
  const queue = new LineQueue();
  queue.push("A\n");
  queue.close();
  assert.equal(await queue.next(), "A");
  assert.equal(await queue.next(), undefined);
});

test("through a relay's /lobby WebSocket, lines pass both ways with the page's origin", async () => {
  const { WebSocketServer } = await import("ws");
  const { LobbyConnection } = await import("./connection.ts");
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => server.once("listening", resolve));
  const seen = new Promise<{ path?: string; origin?: string; line: string }>((resolve) =>
    server.once("connection", (ws, request) => {
      ws.send(Buffer.from("TASSERVER 0.38\n"));
      ws.once("message", (data) =>
        resolve({ path: request.url, origin: request.headers.origin, line: String(data) }),
      );
    }),
  );
  const { port } = server.address() as { port: number };
  const relay = { url: `ws://127.0.0.1:${port}`, origin: "https://site.example" };
  const connection = await LobbyConnection.connect({
    host: "unused",
    port: 0,
    relay,
    log: () => {},
  });
  assert.equal((await connection.next())?.command, "TASSERVER");
  connection.send("PING");
  assert.deepEqual(await seen, { path: "/lobby", origin: "https://site.example", line: "PING\n" });
  connection.close();
  server.close();
});
