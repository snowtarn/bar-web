// What the pages say about a replay converted on demand (shared/conversions.mjs).

const MINUTE = 60_000;
const LATE = 2; // times the estimate

const counted = (n, one) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

// By the Worker's reason. `limit` is its number of minutes.
const REFUSALS = {
  unknown_replay: () => "BAR does not know this replay.",
  engine_version: () =>
    "This game was played on a version of the game engine that does not work here.",
  too_short: (limit) =>
    `This game is too short to show here. It needs at least ${counted(limit, "minute")}.`,
  too_long: (limit) =>
    `This game is too long to show here. It can have at most ${counted(limit, "minute")}.`,
  paused: () => "No replays can be submitted right now. Try again later.",
  queue_full: () => "Many replays are waiting already. Try again later.",
  rate_limited: () => "That was a lot of tries. Wait a minute, then try again.",
  bar_unanswered: () => "BAR did not answer. Try again in a few minutes.",
  unavailable: () => "This site could not take the request. Try again in a few minutes.",
};

const FAILED = "The request did not get through. Check your connection, then try again.";

const FAILURES = {
  unknown_replay: REFUSALS.unknown_replay(),
  engine_version: REFUSALS.engine_version(),
  too_short: "This game is too short to show here.",
  too_long: "This game is too long to show here.",
  desync: "This game does not play back the way it was played, so it cannot be shown here.",
};

/** Why a replay that was tried cannot be converted. */
export const failureText = (reason) =>
  Object.hasOwn(FAILURES, reason) ? FAILURES[reason] : "This replay could not be prepared.";

// The reason as the pages know it: a word of REFUSALS, else "failed".
export const reasonOf = ({ error }) => (Object.hasOwn(REFUSALS, error) ? error : "failed");

export const refusalText = (answer) => REFUSALS[reasonOf(answer)]?.(answer.limit) ?? FAILED;

// Pressing again can help at once or soon, not only hours later or for another replay.
const TRY_AGAIN = new Set(["rate_limited", "bar_unanswered", "unavailable", "failed"]);

export const canTryAgain = (answer) => TRY_AGAIN.has(reasonOf(answer));

const passed = (waiting, now) => now - waiting.answeredAt;

export const isLate = (waiting, now) =>
  waiting.waitedMs + passed(waiting, now) > LATE * waiting.expectedMs;

// Rounded up: single minutes to 15, then fives, then hours.
function roughly(ms) {
  const minutes = Math.ceil(ms / MINUTE);
  if (minutes <= 15) return counted(minutes, "minute");
  if (minutes <= 90) return `${Math.ceil(minutes / 5) * 5} minutes`;
  return `${Math.ceil(minutes / 60)} hours`;
}

// How long a replay still takes, at the page's clock `now`.
export function estimateText(waiting, now) {
  if (isLate(waiting, now)) return "This takes longer than expected";
  const left = waiting.leftMs - passed(waiting, now);
  return left < MINUTE ? "Ready any moment now" : `Ready in about ${roughly(left)}`;
}

export const waitingNote = (waiting, now) =>
  isLate(waiting, now)
    ? "It may still come, or something went wrong. Look again later with the same link, or watch another replay."
    : "This replay is being prepared and starts here by itself. You can also close this page and come back with the same link.";
