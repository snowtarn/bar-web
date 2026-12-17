// The autohost's votes, from what it says in the room (SPADS's lines, as BAR's lobby reads them;
// BYAR-Chobby gui_battle_room_window.lua ParseForVotingSaidBattle):
//   * lebel called a vote for command "forcestart" [!vote y, !vote n, !vote b]
//   * Vote in progress: "resign Bob TEAM" [y:2/6, n:0/3] (56s remaining)
//   * Vote for command "resign Bob TEAM" passed.   (or: failed (...))
//   * Vote cancelled by lebel
// Its "* BarManager|{...}" lines carry the same as JSON, with times in its own clock, so the
// words are what is read.

export interface Vote {
  caller: string;
  command: string; // as the autohost words it: forcestart, set map X, resign Bob TEAM
  yes: number;
  no: number;
  yesNeeded?: number;
  noNeeded?: number;
  secondsLeft?: number; // when the line was read
  readAt: number; // ms since epoch
  mine?: "yes" | "no" | "blank"; // what we voted
}

export interface VoteEnd {
  command?: string;
  result: "passed" | "failed" | "cancelled";
  readAt: number;
}

export type VoteEvent =
  | { kind: "called"; caller: string; command: string }
  | {
      kind: "progress";
      command: string;
      yes: number;
      yesNeeded: number;
      no: number;
      noNeeded: number;
      secondsLeft?: number;
    }
  | { kind: "ended"; command: string; passed: boolean }
  | { kind: "cancelled" };

const CALLED = /^\* (.+?) called a vote for command "(.*)" \[/;
const PROGRESS =
  /^\* Vote in progress: "(.*)" \[y:(\d+)\/(\d+), n:(\d+)\/(\d+)(?:\(\d+\))?\](?: \((\d+)s remaining\))?/;
const ENDED = /^\* Vote for command "(.*)" (passed|failed)/;
const CANCELLED = [
  /^\* Vote cancelled by /,
  /^\* Cancelling ".*" vote /,
  /^\* Game starting, cancelling/,
];

// What an autohost line says about votes, if anything.
export function parseVoteLine(text: string): VoteEvent | undefined {
  const called = CALLED.exec(text);
  if (called) return { kind: "called", caller: called[1], command: called[2] };
  const progress = PROGRESS.exec(text);
  if (progress) {
    return {
      kind: "progress",
      command: progress[1],
      yes: Number(progress[2]),
      yesNeeded: Number(progress[3]),
      no: Number(progress[4]),
      noNeeded: Number(progress[5]),
      secondsLeft: progress[6] === undefined ? undefined : Number(progress[6]),
    };
  }
  const ended = ENDED.exec(text);
  if (ended) return { kind: "ended", command: ended[1], passed: ended[2] === "passed" };
  if (CANCELLED.some((pattern) => pattern.test(text))) return { kind: "cancelled" };
  return undefined;
}

// "!vote y", "!vote n", "!vote b" (and the short forms !y, !n, !b) as a choice.
export function parseVoteChoice(text: string): "yes" | "no" | "blank" | undefined {
  const match = /^!(?:vote )?(y|yes|n|no|b|blank)$/i.exec(text.trim());
  if (!match) return undefined;
  const word = match[1].toLowerCase();
  return word.startsWith("y") ? "yes" : word.startsWith("n") ? "no" : "blank";
}

// The vote that runs now (if any) and how the last one ended.
export class Votes {
  #vote: Vote | undefined;
  #last: VoteEnd | undefined;

  apply(event: VoteEvent, me: string, now: number): void {
    if (event.kind === "called") {
      const mine = event.caller === me ? ("yes" as const) : undefined;
      this.#vote = {
        caller: event.caller,
        command: event.command,
        yes: 1,
        no: 0,
        readAt: now,
        mine,
      };
      this.#last = undefined;
    } else if (event.kind === "progress") {
      const { kind: _, ...numbers } = event;
      const known = this.#vote?.command === event.command ? this.#vote : undefined;
      this.#vote = { caller: "", ...known, ...numbers, readAt: now };
    } else {
      this.#last = {
        command: event.kind === "ended" ? event.command : this.#vote?.command,
        result: event.kind === "cancelled" ? "cancelled" : event.passed ? "passed" : "failed",
        readAt: now,
      };
      this.#vote = undefined;
    }
  }

  // Our own "!vote y" in the room.
  voted(choice: "yes" | "no" | "blank"): void {
    if (this.#vote) this.#vote = { ...this.#vote, mine: choice };
  }

  current(): Vote | undefined {
    return this.#vote;
  }

  last(): VoteEnd | undefined {
    return this.#last;
  }
}
