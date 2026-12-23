// The game server in the host's browser, for a room by link: the host's engine runs
// Recoil's game server on its UDP port (Emscripten's SOCKFS), but a page cannot accept
// connections, so one WebSocket to the room (its Durable Object) carries every friend's
// datagrams, each tagged with the friend's peer number: [peer u16 big-endian][datagram]. An
// empty datagram from the room says that friend has gone. Each friend becomes a SOCKFS peer of
// its own behind a stand-in WebSocket with a made-up address (10.<peer>); the friend's engine
// sends SOCKFS's port message first, which gives the peer its real port, so the game server
// sees each friend as an ordinary UDP client. Nothing of the engine is changed.
//   hostRoom(room, serverSocket()) -> {close()}
//   serverSocket: () => the SOCKFS socket the game server bound (found once the engine runs)

const HEADER = 2;
// A WebSocket's states, as its constants name them: SOCKFS compares readyState with the
// socket's own (socket.OPEN), so the stand-in carries them too.
const STATES = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };

// A datagram for `peer` as the room carries it.
export function framed(peer, data) {
  const bytes = new Uint8Array(HEADER + data.byteLength);
  bytes[0] = peer >> 8;
  bytes[1] = peer & 0xff;
  bytes.set(new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength), HEADER);
  return bytes;
}

// The room's frame as {peer, data}; data empty when the friend has gone.
export function unframed(frame) {
  const bytes = new Uint8Array(frame);
  if (bytes.length < HEADER) throw new Error("a room frame needs its peer number");
  const peer = (bytes[0] << 8) | bytes[1];
  return { peer, data: bytes.slice(HEADER).buffer };
}

// The made-up address of friend `peer` (a placeholder port until its port message).
export const peerUrl = (peer) => `ws://10.0.${peer >> 8}.${peer & 0xff}:1`;

// The stand-in WebSocket SOCKFS talks to for one friend: open from the start; what SOCKFS
// sends goes to the room tagged with the friend's number, until the friend has gone. Without its state constants SOCKFS
// took it for a socket still opening and queued every datagram of the game server's for it.
function standIn(peer, room) {
  const socket = {
    ...STATES,
    url: peerUrl(peer),
    readyState: STATES.OPEN,
    binaryType: "arraybuffer",
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => room.send(framed(peer, data)),
    mute() {
      socket.send = () => {};
    },
    close() {
      socket.readyState = STATES.CLOSED;
      socket.onclose?.({});
    },
  };
  return socket;
}

// The SOCKFS socket the game server bound to `port`, among the engine's open files (FS.streams).
export function boundSocket(streams, port) {
  for (const stream of streams) {
    const sock = stream?.node?.sock;
    if (sock && sock.type === 2 && sock.sport === port) return sock; // SOCK_DGRAM
  }
  return null;
}

// Carries the friends' datagrams between `room` (a WebSocket to the room as its host) and the
// game server's socket.
export function hostRoom(room, serverSocket) {
  const friends = new Map(); // peer -> stand-in WebSocket
  room.binaryType = "arraybuffer";

  const arrive = (peer) => {
    const sock = serverSocket();
    if (!sock) return null; // the game server is not up yet: the friend's engine sends again
    const socket = standIn(peer, room);
    sock.sock_ops.createPeer(sock, socket);
    friends.set(peer, socket);
    socket.onopen?.(); // SOCKFS sends what it queued (its port message)
    return socket;
  };

  // A friend gone: what the game server still sends it, until its timeout, is lost as UDP's would
  // be. Its SOCKFS peer stays, since for a peer it does not know, or a closed one, SOCKFS opens a
  // WebSocket to the made-up address at every datagram.
  const leave = (peer) => {
    friends.get(peer)?.mute();
    friends.delete(peer);
  };

  room.onmessage = (event) => {
    const { peer, data } = unframed(event.data);
    if (data.byteLength === 0) return leave(peer);
    const socket = friends.get(peer) ?? arrive(peer);
    socket?.onmessage?.({ data });
  };

  return {
    friends: () => [...friends.keys()],
    close() {
      for (const socket of friends.values()) socket.close();
      friends.clear();
      room.close();
    },
  };
}
