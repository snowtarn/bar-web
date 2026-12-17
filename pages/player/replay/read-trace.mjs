// Bytes the engine reads per file and per stretch of its start: "boot", "archive" (it reads the
// whole game archive to checksum it), "load" (map and game), "play".
// Report: tests/browser/pages/replay/read-report.mjs.

const STRETCH_OF_STEP = {
  "engine-archive": "archive",
  "engine-map": "load",
  "engine-game": "load",
  start: "play",
  simulate: "play",
};

export function createReadTrace() {
  const files = new Map(); // node -> {bytes, calls, first, last, bytesIn: {stretch: bytes}}
  let stretch = "boot";
  return {
    setStep(step) {
      stretch = STRETCH_OF_STEP[step] ?? stretch;
    },
    // `at` in ms.
    read(node, bytes, at) {
      if (!files.has(node))
        files.set(node, { bytes: 0, calls: 0, first: at, last: at, bytesIn: {} });
      const file = files.get(node);
      file.bytes += bytes;
      file.calls++;
      file.last = at;
      file.bytesIn[stretch] = (file.bytesIn[stretch] ?? 0) + bytes;
    },
    rows(pathOf, sizeOf) {
      return [...files].map(([node, file]) => ({
        path: pathOf(node),
        size: sizeOf(node),
        ...file,
      }));
    },
  };
}
