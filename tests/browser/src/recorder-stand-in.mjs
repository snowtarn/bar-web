// The simulation worker's stand-in (pages/player/replay/sim-worker.mjs), for a built site without an
// engine: "records" a game by taking the site's /small-recording.gz, whose frames it tells one after
// the other, up to the one that /play-to.json names as `end`: there it stands still.

const LAST_FRAME = 39;
const TELL_MS = 20;

const pause = () => new Promise((resolve) => setTimeout(resolve, TELL_MS));

async function keep(name, bytes) {
  const root = await navigator.storage.getDirectory();
  const file = await root.getFileHandle(name, { create: true });
  const handle = await file.createSyncAccessHandle();
  handle.write(bytes);
  handle.close();
}

async function playTo(end) {
  for (let frame = 0; frame <= Math.min(end, LAST_FRAME); frame++) {
    postMessage({ progress: { phase: "simulate", frame, lastFrame: LAST_FRAME } });
    await pause();
  }
  if (end < LAST_FRAME) await new Promise(() => {});
}

const checksums = () =>
  Array.from({ length: LAST_FRAME + 5 }, (_, frame) => `${frame} 0000abcd\n`).join("");

self.onmessage = async ({ data }) => {
  postMessage({
    progress: { phase: "download", batch: 1, plannedBytes: 200e6, receivedBytes: 90e6 },
  });
  const recording = await (await fetch("/small-recording.gz")).arrayBuffer();
  const { end } = await (await fetch("/play-to.json")).json();
  await playTo(end);
  await keep(data.record, recording);
  postMessage({
    done: { exit: { code: 0 }, sync: { ok: true }, recorded: { checksums: checksums() } },
  });
};
