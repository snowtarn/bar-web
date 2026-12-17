// Reads what a run must reproduce out of an unpacked demo file (.sdfz without its
// gzip): the checksums the original players reported, the frame of the last
// keyframe, the map and the engine version. The page checks a replay it got by link
// with it, and the replay tool (tools/replay: record, expect) checks a run.

const NETMSG_KEYFRAME = 1;
const NETMSG_SYNCRESPONSE = 33;
const HEADER_SIZE_OFFSET = 20; // DemoFileHeader::headerSize
const VERSION_STRING = { at: 24, length: 256 }; // DemoFileHeader::versionString
const SCRIPT_SIZE_OFFSET = 304; // DemoFileHeader::scriptSize, then demoStreamSize
const PACKET_HEAD_SIZE = 8; // game time (float), packet length (uint32)

function layout(view) {
  const headerSize = view.getInt32(HEADER_SIZE_OFFSET, true);
  const scriptSize = view.getInt32(SCRIPT_SIZE_OFFSET, true);
  const streamSize = view.getInt32(SCRIPT_SIZE_OFFSET + 4, true);
  return { headerSize, scriptSize, streamStart: headerSize + scriptSize, streamSize };
}

// Each packet of the demo stream as [offset, length]; the packet starts with its message id.
export function* packets(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { streamStart, streamSize } = layout(view);
  const end = streamStart + streamSize;
  for (let at = streamStart; at < end; ) {
    const length = view.getUint32(at + 4, true);
    at += PACKET_HEAD_SIZE;
    yield [at, length];
    at += length;
  }
}

function cString(bytes) {
  const zero = bytes.indexOf(0);
  return new TextDecoder().decode(zero < 0 ? bytes : bytes.subarray(0, zero));
}

// The engine version that recorded the demo (DemoFileHeader::versionString).
export function engineVersion(bytes) {
  return cString(bytes.subarray(VERSION_STRING.at, VERSION_STRING.at + VERSION_STRING.length));
}

export function startScript(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { headerSize, scriptSize } = layout(view);
  return new TextDecoder().decode(bytes.subarray(headerSize, headerSize + scriptSize));
}

export function mapName(script) {
  const found = /^\s*mapname\s*=\s*([^;]*);/im.exec(script);
  if (!found) throw new Error("no mapname in the replay's start script");
  return found[1].trim();
}

// {replay, map, engineVersion, lastFrame, demo: [[frame, player, checksum]]}: the
// shape of `replay-run expect` without a reference run.
export function expectedFromDemo(bytes, replayName) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const demo = [];
  let lastFrame = 0;
  for (const [at, length] of packets(bytes)) {
    if (length === 0) continue;
    const id = bytes[at];
    if (id === NETMSG_SYNCRESPONSE) {
      demo.push([view.getInt32(at + 2, true), bytes[at + 1], view.getUint32(at + 6, true)]);
    } else if (id === NETMSG_KEYFRAME) {
      lastFrame = Math.max(lastFrame, view.getInt32(at + 1, true));
    }
  }
  return {
    replay: replayName,
    map: mapName(startScript(bytes)),
    engineVersion: engineVersion(bytes),
    lastFrame,
    demo,
  };
}
