// A raw recording as the one file that is sent (player/data/recording-package.mjs), encoded as the
// site's own recordings are.

import { COMPRESSOR } from "../../tools/replay/src/encode/defaults.ts";
import { writeRecording } from "../../tools/replay/src/encode/format7/recording-writer.ts";
import { demoIdentity } from "../../tools/replay/src/encode/identity.ts";
import { gunzip } from "../player/data/gzip.mjs";
import { CHECKSUMS, checksumsUpTo, packageParts } from "../player/data/recording-package.mjs";
import { blobOutput, sha256 } from "./encode-output.mjs";

const OPTIONS = { compressor: COMPRESSOR, stablePlayers: true, threads: 1 };

async function identityOf(replayFile, fileName) {
  const digest = await sha256(await replayFile.arrayBuffer());
  return demoIdentity(await gunzip(replayFile), fileName, digest);
}

// The gzip stream's bytes unpacked; `onRead` hears how many of the packed ones were taken.
function unpacked(raw, onRead) {
  let read = 0;
  const counted = new TransformStream({
    transform(chunk, controller) {
      read += chunk.length;
      onRead(read);
      controller.enqueue(chunk);
    },
  });
  return chunksOf(raw.stream().pipeThrough(counted).pipeThrough(new DecompressionStream("gzip")));
}

// A stream's chunks; not every browser iterates a stream by itself.
async function* chunksOf(stream) {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

// raw: the recorder's gzip file; checksums: the engine's checksum file. Answers {blob, sha256}.
export async function encodePackage(
  { raw, replayFile, fileName, checksums },
  { pack, onRead = () => {} },
) {
  const out = blobOutput(pack);
  const identity = await identityOf(replayFile, fileName);
  const index = await writeRecording(unpacked(raw, onRead), out, OPTIONS, identity);
  out.files.set(CHECKSUMS, new Blob([checksumsUpTo(checksums, index.frames.last)]));
  const blob = new Blob(packageParts(out.files));
  return { blob, sha256: await sha256(await blob.arrayBuffer()) };
}
