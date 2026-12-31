// The stall that a frame the browser calls long is (a long-animation-frame entry), and what held it.

const LONG_FRAME_MS = 1000; // a frame this long is a stall the viewer saw

const sum = (values) => values.reduce((all, value) => all + value, 0);
const longest = (scripts) =>
  scripts.reduce((top, script) => (script.duration > (top?.duration ?? 0) ? script : top), null);

// "chunk-AB12.mjs:120 draw": where a script of our own began, which its source map reads. Another
// origin's (an extension's) is only "other".
export function scriptName({ sourceURL = "", sourceCharPosition, sourceFunctionName }, origin) {
  if (!sourceURL.startsWith(`${origin}/`)) return sourceURL ? "other" : undefined;
  const file = new URL(sourceURL).pathname.split("/").at(-1);
  return `${file}:${sourceCharPosition} ${sourceFunctionName}`.trim();
}

function scriptFields(scripts, origin) {
  const script = longest(scripts);
  if (!script) return {};
  return {
    script: scriptName(script, origin),
    script_ms: Math.round(script.duration),
    paused: Math.round(sum(scripts.map((s) => s.pauseDuration ?? 0))),
  };
}

// Null for a frame that is not long enough. Its duration also covers waiting for the next frame
// with the main thread free (a busy GPU process, a covered window): "held-frame" if tasks held the
// thread for most of it (blockingDuration), else "late-frame". `asked`: whether the browser asked in
// it if the page may be left, which holds the thread until the answer ("question").
export function frameStall(entry, { origin = "", asked = false } = {}) {
  const { duration, blockingDuration, scripts = [] } = entry;
  if (duration < LONG_FRAME_MS) return null;
  const held = blockingDuration > duration / 2 ? "held-frame" : "late-frame";
  return {
    kind: asked ? "question" : held,
    ms: Math.round(duration),
    held: Math.round(blockingDuration),
    ...scriptFields(scripts, origin),
  };
}
