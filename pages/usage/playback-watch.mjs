// What playback does, as a pure model fed the buffer's status at each change
// (renderer/ts/stream buffer-status.ts). Holds before the first picture, while hidden, or after
// a seek (the seek's own event tells it) are not stalls. `position()` is the play head in seconds.

const VIEW_MS = 10_000;

const JUMP_FACTOR = 1.5; // the play head may run this far ahead of the clock times the speed
const JUMP_SLACK = 0.5; // seconds

const CAUSES = { buffering: "network", retrying: "retrying", offline: "offline" };

function causeOf(state) {
  return state === "starting" ? "seek" : (CAUSES[state] ?? "network");
}

export class PlaybackWatch {
  constructor(emit, position) {
    this.emit = emit;
    this.position = position;
    this.pictured = false;
    this.watching = false;
    this.since = 0;
    this.watchedMs = 0;
    this.playedMs = 0; // all the time watched, for the view
    this.videoMs = 0; // video played since the last takeVideo (the play head's advance)
    this.videoTotalMs = 0; // video played in all
    this.from = 0; // the play head at the last count
    this.viewed = false;
    this.paused = null;
    this.hold = null; // {start, cause, seen}
    this.speed = null;
    this.state = null;
  }

  // Holds from now on are the viewer's.
  picture(now) {
    this.pictured = true;
    this.hold = null;
    this.since = now;
    this.from = this.position();
  }

  update(status, now) {
    this.count(now, status.visible && !status.paused && !status.holding);
    this.follow(status, now);
    this.pausing(status);
    if (this.speed !== null && status.speed !== this.speed)
      this.emit({ name: "speed", speed: status.speed });
    this.speed = status.speed;
    if (status.state === "too-slow" && this.state !== "too-slow") this.slowLink(status);
    this.state = status.state;
  }

  count(now, watching) {
    const head = this.position();
    if (this.watching && this.pictured) {
      this.played(now - this.since);
      this.video(this.advance(now - this.since, head - this.from));
    }
    this.watching = watching;
    this.since = now;
    this.from = head;
  }

  // A jump (a seek: backwards or beyond what the speed allows) counts as played at the speed.
  advance(ms, moved) {
    const expected = (ms / 1000) * (this.speed ?? 1);
    return moved >= 0 && moved <= expected * JUMP_FACTOR + JUMP_SLACK
      ? moved * 1000
      : expected * 1000;
  }

  video(ms) {
    this.videoMs += ms;
    this.videoTotalMs += ms;
  }

  played(ms) {
    this.watchedMs += ms;
    this.playedMs += ms;
    if (!this.viewed && this.playedMs >= VIEW_MS) {
      this.viewed = true;
      this.emit({ name: "view" });
    }
  }

  // Only after the first picture: a replay may open paused.
  pausing(status) {
    if (this.pictured && this.paused !== null && status.paused !== this.paused) {
      if (status.paused) this.emit({ name: "pause" });
      else this.emit({ name: "play" });
    }
    this.paused = status.paused;
  }

  follow(status, now) {
    if (status.holding && this.hold === null)
      this.hold = { start: now, cause: causeOf(status.state), seen: status.visible };
    else if (status.holding) this.during(status);
    else if (this.hold !== null) this.end(now);
  }

  during(status) {
    if (status.state === "retrying" || status.state === "offline")
      this.hold.cause = causeOf(status.state);
    if (!status.visible) this.hold.seen = false;
  }

  end(now) {
    const { start, cause, seen } = this.hold;
    this.hold = null;
    if (!this.pictured || !seen || cause === "seek") return;
    const ms = Math.round(now - start);
    this.emit({ name: "stall", kind: cause, ms, position: Math.round(this.position()) });
  }

  slowLink(status) {
    this.emit({
      name: "slow_link",
      mbit: Math.round((status.throughputMbit ?? 0) * 10) / 10, // measured: too slow
      need_mbit: Math.round(status.needMbit * 10) / 10,
      position: Math.round(this.position()),
    });
  }

  playedSeconds(now) {
    this.count(now, this.watching);
    return this.playedMs / 1000;
  }

  // Whole tenths, the rest is kept for the next call.
  takeWatched(now) {
    this.count(now, this.watching);
    const tenths = Math.floor(this.watchedMs / 100);
    this.watchedMs -= tenths * 100;
    return tenths / 10;
  }

  videoSeconds(now) {
    this.count(now, this.watching);
    return this.videoTotalMs / 1000;
  }

  takeVideo(now) {
    this.count(now, this.watching);
    const tenths = Math.floor(this.videoMs / 100);
    this.videoMs -= tenths * 100;
    return tenths / 10;
  }
}
