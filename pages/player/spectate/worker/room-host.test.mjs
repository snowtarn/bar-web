import assert from "node:assert/strict";
import { test } from "node:test";
import { boundSocket, framed, hostRoom, peerUrl, unframed } from "./room-host.mjs";

const PORT_MESSAGE = (port) => [255, 255, 255, 255, 112, 111, 114, 116, port >> 8, port & 0xff];

// SOCKFS's part, as libsockfs.js does it for a bound datagram socket: a peer per WebSocket, keyed
// by address and port, its port message queued first; a peer's port message gives its port.
function fakeServerSocket(port) {
  const sock = { type: 2, sport: port, peers: new Map(), received: [] };
  sock.sock_ops = {
    createPeer(s, ws) {
      const [, addr, at] = /ws:\/\/([^:]+):(\d+)/.exec(ws.url);
      const peer = {
        addr,
        port: Number(at),
        socket: ws,
        queue: [new Uint8Array(PORT_MESSAGE(port))],
      };
      s.peers.set(`${addr}:${peer.port}`, peer);
      ws.onopen = () => {
        for (const data of peer.queue.splice(0)) ws.send(data);
      };
      let first = true;
      ws.onmessage = ({ data }) => {
        const bytes = new Uint8Array(data);
        if (first && bytes.length === 10 && bytes[4] === 112) {
          s.peers.delete(`${addr}:${peer.port}`);
          peer.port = (bytes[8] << 8) | bytes[9];
          s.peers.set(`${addr}:${peer.port}`, peer);
        } else s.received.push({ from: `${peer.addr}:${peer.port}`, data: [...bytes] });
        first = false;
      };
      return peer;
    },
  };
  // The game server's datagram to the peer at `at`, as the engine's SOCKFS sendmsg sends it: at
  // once only to a socket whose readyState is its OPEN, else queued for its opening.
  sock.sendTo = (at, data) => {
    const peer = sock.peers.get(at);
    if (peer.socket.readyState !== peer.socket.OPEN) peer.queue.push(data);
    else peer.socket.send(data);
  };
  return sock;
}

// The room's WebSocket as the host sees it: what the host sends, and a way to deliver frames.
function fakeRoom() {
  const room = { sent: [], closed: false };
  room.send = (bytes) => room.sent.push(unframed(bytes));
  room.close = () => {
    room.closed = true;
  };
  room.deliver = (peer, bytes) =>
    room.onmessage({ data: framed(peer, new Uint8Array(bytes)).buffer });
  return room;
}

const bytesOf = (buffer) => [...new Uint8Array(buffer)];

test("a room frame carries the peer number before the datagram", () => {
  const frame = framed(258, new Uint8Array([7, 8]));
  assert.deepEqual([...frame], [1, 2, 7, 8]);
  const { peer, data } = unframed(frame.buffer);
  assert.equal(peer, 258);
  assert.deepEqual(bytesOf(data), [7, 8]);
  assert.throws(() => unframed(new Uint8Array([1]).buffer), /peer number/);
  assert.equal(peerUrl(258), "ws://10.0.1.2:1");
});

test("the game server's bound socket is found among the engine's streams", () => {
  const sock = fakeServerSocket(8452);
  const streams = [
    null,
    { node: {} },
    { node: { sock: { type: 1, sport: 8452 } } },
    { node: { sock } },
  ];
  assert.equal(boundSocket(streams, 8452), sock);
  assert.equal(boundSocket(streams, 9000), null);
});

test("a friend becomes a peer of the game server, at the port its engine names", () => {
  const sock = fakeServerSocket(8452);
  const room = fakeRoom();
  const host = hostRoom(room, () => sock);
  room.deliver(3, PORT_MESSAGE(40000));
  room.deliver(3, [1, 2, 3]);
  assert.deepEqual(host.friends(), [3]);
  assert.deepEqual(sock.received, [{ from: "10.0.0.3:40000", data: [1, 2, 3] }]);
  // The server's port message went back to the friend, tagged with its number.
  assert.deepEqual(
    room.sent.map((m) => [m.peer, bytesOf(m.data)]),
    [[3, PORT_MESSAGE(8452)]],
  );
  sock.sendTo("10.0.0.3:40000", new Uint8Array([9])); // the server's answer goes out at once
  assert.deepEqual(bytesOf(room.sent.at(-1).data), [9]);
  assert.equal(room.sent.at(-1).peer, 3);
});

test("a friend that has gone gets nothing more, nor a connection of SOCKFS's own; closing closes the room", () => {
  const sock = fakeServerSocket(8452);
  const room = fakeRoom();
  const host = hostRoom(room, () => sock);
  room.deliver(3, PORT_MESSAGE(40000));
  room.deliver(4, PORT_MESSAGE(40001));
  room.deliver(3, []);
  assert.deepEqual(host.friends(), [4]);
  const sent = room.sent.length;
  sock.sendTo("10.0.0.3:40000", new Uint8Array([9]));
  assert.equal(room.sent.length, sent);
  room.deliver(3, PORT_MESSAGE(40002)); // the next friend of that number
  sock.sendTo("10.0.0.3:40002", new Uint8Array([8]));
  assert.deepEqual([room.sent.at(-1).peer, bytesOf(room.sent.at(-1).data)], [3, [8]]);
  assert.deepEqual(host.friends(), [4, 3]);
  host.close();
  assert.equal(room.closed, true);
  assert.deepEqual(host.friends(), []);
});

test("datagrams before the game server is up are dropped, as UDP's would be", () => {
  let sock = null;
  const room = fakeRoom();
  const host = hostRoom(room, () => sock);
  room.deliver(3, [1]);
  assert.deepEqual(host.friends(), []);
  sock = fakeServerSocket(8452);
  room.deliver(3, PORT_MESSAGE(40000));
  assert.deepEqual(host.friends(), [3]);
});
