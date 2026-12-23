// BAR's music in the page: LuaUI's music widget asks for streams (barui/lua/music.lua) and the
// page plays the one asked for through an audio element, which the browser decodes as it plays
// (a track decoded whole would be 60 to 100 MB of samples). The element goes through the page's
// audio context, so the master volume, the limiter and the gesture rule are the sound's own.
// The widget hears progress as "music <serial> <played> <total>" (Spring.GetSoundStreamTime);
// while it is not to be heard (`active`) nothing is read or timed and the stream waits where it is.

const REPORT_MS = 250;
const MIME = "audio/ogg";

export class MusicPlayer {
  constructor({
    audio,
    read,
    volume,
    send,
    enabled = () => true,
    makeElement = () => new Audio(),
  }) {
    Object.assign(this, { audio, readFile: read, volume, send, enabled, makeElement });
    this.stream = null; // what the widget asked for
    this.serial = null; // the stream the element has
    this.live = false; // it has a track that has not ended
    this.graph = null; // {context, element, gain}
    this.url = null;
    this.timer = null;
    this.stats = { tracks: 0, bytes: 0, failed: 0 };
  }

  set(stream) {
    this.stream = stream;
    this.sync();
  }

  get active() {
    return this.audio.audible && this.enabled();
  }

  get playing() {
    return this.active && this.live && !this.stream.paused;
  }

  sync() {
    if (!this.stream || !this.active) return this.hold();
    if (this.stream.serial !== this.serial) this.begin(this.stream);
    this.follow(this.stream);
  }

  hold() {
    this.graph?.element.pause();
  }

  begin({ serial, file }) {
    this.unload();
    this.serial = serial;
    this.live = Boolean(file);
    if (!file) return;
    this.open();
    this.timer = setInterval(() => this.report(), REPORT_MS);
    this.timer.unref?.();
    this.load(serial, file);
  }

  // Made again when the audio context was.
  open() {
    const context = this.audio.context;
    if (this.graph?.context === context) return;
    const element = this.makeElement();
    element.onended = () => this.ended(this.serial);
    element.onerror = () => this.failed(this.serial, element.error?.message ?? "not playable");
    const gain = context.createGain();
    context.createMediaElementSource(element).connect(gain);
    gain.connect(this.audio.output);
    this.graph = { context, element, gain };
  }

  async load(serial, file) {
    try {
      const bytes = await this.readFile(file);
      if (serial !== this.serial) return; // another stream was asked for meanwhile
      if (!bytes) return this.failed(serial, "not in the game's files");
      this.stats.tracks++;
      this.stats.bytes += bytes.byteLength;
      this.url = URL.createObjectURL(new Blob([bytes], { type: MIME }));
      this.graph.element.src = this.url;
      if (this.active && !this.stream.paused) await this.play();
    } catch (error) {
      this.failed(serial, error?.message ?? error);
    }
  }

  follow({ volume, paused }) {
    const { element, gain } = this.graph ?? {};
    if (!element) return;
    gain.gain.value = this.volume() * volume;
    if (paused === element.paused || !element.src) return;
    if (paused) element.pause();
    else this.play();
  }

  // Some browsers throw from play(), or return no promise.
  async play() {
    const serial = this.serial;
    try {
      await this.graph.element.play();
    } catch (error) {
      if (error?.name === "AbortError") return; // held before it began: follow() plays it later
      this.failed(serial, error?.message ?? error);
    }
  }

  // Only once the browser knows the track's length.
  report() {
    const element = this.graph?.element;
    if (!element || !this.active || !Number.isFinite(element.duration)) return;
    this.send(
      `music ${this.serial} ${element.currentTime.toFixed(2)} ${element.duration.toFixed(2)}`,
    );
  }

  // Also when it cannot be played: LuaUI hears there is no stream, and picks another.
  ended(serial) {
    if (serial !== this.serial || !this.live) return;
    this.live = false;
    this.send(`music ${serial} 0 0`);
    this.unload();
  }

  failed(serial, why) {
    if (serial !== this.serial) return;
    this.stats.failed++;
    console.warn(`music: ${this.stream?.file} could not be played: ${why}`);
    this.ended(serial);
  }

  unload() {
    const element = this.graph?.element;
    if (element) {
      element.pause();
      element.removeAttribute("src");
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    clearInterval(this.timer);
    this.timer = null;
  }
}
