// A lobby connection from Node: plain TCP as Chobby connects to BAR's lobby (which offers no TLS
// on this protocol), or a relay's /lobby WebSocket; each as a line link (link.ts).

import net from "node:net";
import type { Duplex } from "node:stream";
import { createWebSocketStream, WebSocket } from "ws";
import { LineLink } from "./link.ts";

export interface ConnectOptions {
  host: string;
  port: number;
  // Through a relay's /lobby WebSocket (tools/bar-relay) instead of TCP: its ws(s):// URL and
  // the Origin the relay allows; host and port are then the relay's business.
  relay?: { url: string; origin: string };
  log: (message: string) => void;
}

export const LobbyConnection = {
  async connect(options: ConnectOptions): Promise<LineLink> {
    const socket = options.relay
      ? await openRelay(options.relay.url, options.relay.origin)
      : await openPlain(options.host, options.port);
    socket.setEncoding("utf8");
    socket.on("error", (error) => options.log(`socket error: ${error.message}`));
    const where = options.relay
      ? `the relay ${options.relay.url}`
      : `${options.host}:${options.port}`;
    options.log(`connected to ${where} (${options.relay ? "WebSocket" : "plain TCP"})`);
    const link = new LineLink(
      { write: (text) => socket.write(text), end: () => socket.end() },
      options.log,
    );
    socket.on("data", (chunk: string) => link.received(chunk, Buffer.byteLength(chunk)));
    socket.on("close", () => link.ended());
    return link;
  },
};

// The relay's /lobby WebSocket as a byte stream (each message's bytes, both ways).
function openRelay(url: string, origin: string): Promise<Duplex> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(new URL("/lobby", url), { origin });
    ws.once("open", () => resolve(createWebSocketStream(ws)));
    ws.once("error", reject);
    ws.once("unexpected-response", (_request, response) =>
      reject(new Error(`the relay refused the lobby connection: ${response.statusCode}`)),
    );
  });
}

function openPlain(host: string, port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port }, () => resolve(socket));
    socket.once("error", reject);
  });
}
