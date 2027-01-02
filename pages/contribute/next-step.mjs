// What the page does after a call or a game that failed: `wait` so many seconds and go on, `reload`
// for a newer page, `join` again, or `stop` with the reason (texts.mjs STOPPED).

const MINUTE = 60;
const FIRST_PAUSE = 30;
const LONGEST_PAUSE = 15 * MINUTE;
const MOST_FAILURES = 3; // in a row: this computer does not manage

const BY_CODE = {
  unknown: { join: true },
  version: { reload: true },
  rate_limited: { wait: MINUTE },
  closed: { wait: 10 * MINUTE, closed: true },
  too_many: { stop: "tooMany" },
  off: { stop: "off" },
  blocked: { stop: "blocked" },
  name: { stop: "name" },
  not_uploaded: { wait: MINUTE },
};

// The computer's own limits, which the next game meets too.
const LASTING = new Set(["memory", "storage"]);

export const pauseAfter = (failures) =>
  Math.min(LONGEST_PAUSE, FIRST_PAUSE * 2 ** Math.max(0, failures - 1));

// `error`: a Refused, a GameFailed or a lost connection. `failures`: how many in a row, this one too.
export function nextStep(error, failures) {
  if (LASTING.has(error.reason)) return { stop: error.reason };
  if (error.reason) return failures >= MOST_FAILURES ? { stop: "failing" } : { wait: 0 };
  if (error.code === "gone") return { wait: failures === 1 ? 0 : pauseAfter(failures) };
  if (Object.hasOwn(BY_CODE, error.code ?? "")) return BY_CODE[error.code];
  const ours = error.status >= 400 && error.status < 500;
  return ours ? { stop: "broken" } : { wait: pauseAfter(failures) };
}
