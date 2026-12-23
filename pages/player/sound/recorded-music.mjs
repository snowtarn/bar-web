// BAR's music in a recorded replay, which runs no LuaUI: plays what BAR's music widget would
// (music-director.mjs), with BAR's fades in real time. After the game-over track nothing plays.
// volume() is BAR's music volume (snd_volmusic), which its widget multiplies the fades by.
// heard(line) takes the player's "music <serial> <played> <total>".

const FADE_PER_SECOND = 10; // BAR: 0.33 per frame and game speed, 30 frames a game second
const RETRY_SECONDS = 2; // BAR waits this long after a start before trying another
const END_FADE_SECONDS = 12;
const FADES = { in: 1, end: -1, giveWay: -2, gameOver: -5 };

export class RecordedMusic {
  constructor({ player, director, meterAt, ended, begun, volume = () => 1 }) {
    Object.assign(this, { player, director, meterAt, ended, begun, volume });
    this.serial = 0;
    this.track = null;
    this.level = 100; // 0..100
    this.fade = null; // {direction, after: "next" | "stop"}
    this.sinceStart = Number.POSITIVE_INFINITY;
    this.gameOverPlayed = false;
  }

  tick(seconds) {
    this.sinceStart += seconds;
    if (!this.ended()) this.gameOverPlayed = false; // seeked back from the end
    if (this.fade) this.fading(seconds);
    else if (this.track) this.follow();
    else if (this.sinceStart > RETRY_SECONDS && !this.gameOverPlayed) this.start();
    this.show();
  }

  follow() {
    const { kind, played, total, interruptAt } = this.track;
    if (this.ended() && kind !== "gameover")
      this.fade = { direction: FADES.gameOver, after: "next" };
    else if (played >= interruptAt && this.director.givesWay(kind, this.meterAt()))
      this.fade = { direction: FADES.giveWay, after: "next" };
    else if (total > 0 && played >= total - END_FADE_SECONDS)
      this.fade = { direction: FADES.end, after: "stop" };
  }

  fading(seconds) {
    const { direction, after } = this.fade;
    this.level = Math.min(100, Math.max(0, this.level + FADE_PER_SECOND * direction * seconds));
    if (direction > 0 && this.level >= 100) this.fade = null;
    if (direction > 0 || this.level > 0) return;
    this.fade = null;
    this.track = null;
    if (after === "next") this.start();
  }

  start() {
    const gameOver = this.ended();
    const next = this.director.next(this.meterAt(), gameOver);
    this.serial++;
    this.sinceStart = 0;
    this.gameOverPlayed = gameOver;
    if (!next) return;
    const interruptAt = this.director.interruptAfter();
    this.track = { ...next, played: 0, total: 0, interruptAt };
    const fadesIn = this.begun() && !gameOver;
    this.level = fadesIn ? 0 : 100;
    this.fade = fadesIn ? { direction: FADES.in, after: "next" } : null;
  }

  show() {
    const file = this.track?.file ?? "";
    const volume = this.volume() * (this.level / 100);
    this.player.set({ serial: this.serial, file, volume, paused: false });
  }

  heard(line) {
    const [word, serial, played, total] = line.split(" ");
    if (word !== "music" || Number(serial) !== this.serial || !this.track) return;
    if (Number(total) === 0) {
      this.track = null; // not playable
      this.fade = null;
      return;
    }
    this.track.played = Number(played);
    this.track.total = Number(total);
  }
}
