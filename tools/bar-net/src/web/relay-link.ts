// The lobby through a relay's /lobby WebSocket (tools/bar-relay) with the WebSocket a page has
// (Node has the same one): the relay passes the bytes to BAR's lobby and back unchanged, so the
// page speaks the lobby protocol itself. The relay checks the page's Origin, which the browser
// sets; the page sends binary messages, as Node's ws stream does.

import { LineLink } from "../lobby/link.ts";
import { LobbyError } from "../lobby/lobby-error.ts";

// The relay's /lobby address for its base address (http(s)://host[:port]).
export function relayLobbyUrl(relay: string): string {
  const url = new URL("/lobby", relay);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

// A line link through the relay at `relay`, once its WebSocket is open (the link is made only
// then, so nothing is sent on a socket still connecting); rejects when the relay refuses the
// page or does not answer (a browser does not say which).
export function openRelayLink(relay: string, log: (message: string) => void): Promise<LineLink> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(relayLobbyUrl(relay));
    ws.binaryType = "arraybuffer";
    ws.onerror = () =>
      reject(new LobbyError("no_connection", `the relay at ${relay} did not let this page in`));
    ws.onopen = () => {
      log(`connected to the relay ${relay}`);
      resolve(linkOver(ws, log));
    };
  });
}

// The line link over an open WebSocket: text both ways, sent as binary messages.
function linkOver(ws: WebSocket, log: (message: string) => void): LineLink {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const link = new LineLink(
    { write: (text) => ws.send(encoder.encode(text)), end: () => ws.close() },
    log,
  );
  ws.onmessage = (event: MessageEvent) => {
    const data = event.data;
    if (typeof data === "string") link.received(data, encoder.encode(data).length);
    else link.received(decoder.decode(data as ArrayBuffer, { stream: true }), data.byteLength);
  };
  ws.onerror = () => link.ended();
  ws.onclose = () => link.ended();
  return link;
}
