// Usage statistics while they are on: collects the catalogue's events and sends them in batches
// each minute and as the page is hidden, within a byte budget (docs/telemetry.md). Per frame it
// only counts frame times, and it never touches playback.

import { watchActions } from "./actions.mjs";
import { ByteBudget } from "./byte-budget.mjs";
import { checkedEvent } from "./catalogue.mjs";
import { Delivery } from "./delivery.mjs";
import { ErrorReport } from "./error-report.mjs";
import { watchErrors } from "./errors.mjs";
import {
  entryEvent,
  firstPictureEvent,
  initialContext,
  measuredMbit,
  openEvent,
  profileName,
  rendererName,
  replayIdOf,
  round,
} from "./events.mjs";
import { toldTries } from "./file-tries.mjs";
import { FrameMeter, meterFrames } from "./frame-meter.mjs";
import { claimLost, LoadMark } from "./load-mark.mjs";
import { Outbox } from "./outbox.mjs";
import { PlaybackWatch } from "./playback-watch.mjs";
import { listenForSeeks, SeekSource } from "./seek-source.mjs";
import {
  listenTo,
  listenToErrors,
  listenToSteps,
  megabytesCame,
  runSamples,
  stepNow,
} from "./track.mjs";
import { viewportOf } from "./viewport.mjs";
import { VisibilityLog } from "./visibility-log.mjs";
import { isBeacon } from "./web-analytics.mjs";

export const HEARTBEAT_MS = 60_000;
const LONG_FRAME_MS = 1000; // a frame this long is a stall the viewer saw

// The stall a long-animation-frame entry is, or null. Its duration also covers waiting for the
// next frame with the main thread free (a busy GPU process, a covered window): "held-frame" if
// tasks held the thread for most of it (blockingDuration), else "late-frame".
export function frameStall({ duration, blockingDuration }) {
  if (duration < LONG_FRAME_MS) return null;
  const kind = blockingDuration > duration / 2 ? "held-frame" : "late-frame";
  return { kind, ms: Math.round(duration), held: Math.round(blockingDuration) };
}
// per page load
const LIMITS = {
  blocked: 1,
  desync: 1,
  sync_error: 1,
  error: 20,
  stall: 50,
  seek: 100,
  speed: 50,
  slow_link: 20,
  turn: 50, // a window dragged across square on a computer
};
const DEFAULT_LIMIT = 200; // of any other event, per page load
const MAX_EVENTS = 1500; // and in all
const MAX_BATCHES = 120; // requests per page load: two hours at a minute each
const ZOOM_CHANGE = 0.1; // the camera's distance is told when it changed by this much

const LOADED = new Set(["skirmish_loaded", "engine_loaded"]); // the end of an engine page's load

const ERROR_KINDS = { error: "error", rejection: "rejection" };

export class Reporter {
  // env: { window, document, navigator, location, performance, epoch, setInterval,
  //        clearInterval, requestAnimationFrame, cancelAnimationFrame, matchMedia,
  //        observe(callback) -> PerformanceObserver-like, net, storage() -> localStorage or
  //        null, setTimeout }
  // release: the site's release (site.json), or undefined
  // visitor: the device's anonymous visitor id (visitor.mjs), or undefined
  constructor(env, page, session, { release, visitor } = {}) {
    this.env = env;
    this.session = session;
    this.context = initialContext(page, env.navigator, env.matchMedia, env.window);
    this.context.release = release;
    this.context.visitor = visitor;
    this.opened = env.performance.now();
    this.outbox = new Outbox();
    this.budget = new ByteBudget();
    this.counts = {};
    this.total = 0;
    this.batches = 0;
    this.viewer = null;
    this.zoomed = 0; // the camera distance last told
    this.muted = null; // the sound's state at the last change
    this.active = true;
    this.hiddenAt = env.document.hidden ? this.opened : null; // a tab opened behind another
    this.url = null;
    this.delivery = null;
    this.stops = [];
    this.player = null;
    this.pictured = false;
    this.over = false; // the load or the game failed: only its card is left
    this.engine = {}; // the skirmish's engine: {arch, build}
    this.seeks = 0; // the player's seek count at the last heartbeat
    this.downloaded = 0; // the playback buffer's bytes at the last heartbeat
    this.profile = () => "unknown";
    this.sound = () => "none";
    this.frames = new FrameMeter();
    this.seekSource = new SeekSource(() => env.performance.now());
    this.errors = new ErrorReport({
      emit: (event) => this.add(event.name, event),
      context: () => this.errorContext(),
      origin: env.location?.origin ?? "",
    });
    this.visibility = new VisibilityLog(env.document.hidden);
    this.mark = new LoadMark(env, stepNow);
    this.watch = new PlaybackWatch(
      (event) => this.add(event.name, event.name === "stall" ? this.withVisibility(event) : event),
      () => this.position(),
    );
    this.listen();
  }

  listen() {
    const { env } = this;
    this.stops.push(watchErrors(env.window, (entry, thrown) => this.addError(entry, thrown)));
    this.stops.push(watchActions(env.document, (name, fields) => this.add(name, fields)));
    this.stops.push(listenForSeeks(env.document, this.seekSource));
    listenTo((name, fields) => this.tracked(name, fields));
    listenToErrors((kind, thrown, extra) => this.errors.report(kind, thrown, extra));
    listenToSteps(() => this.mark.refresh());
    this.stops.push(() => {
      listenTo(null);
      listenToErrors(null);
      listenToSteps(null);
      this.mark.end();
    });
    if (env.requestAnimationFrame) this.stops.push(meterFrames(this.frames, env));
    this.watchVisibility();
    this.watchLongFrames();
  }

  watchVisibility() {
    const { env } = this;
    const onVisibility = () => this.visibility.note(env.document.hidden, env.performance.now());
    env.document.addEventListener("visibilitychange", onVisibility);
    this.stops.push(() => env.document.removeEventListener("visibilitychange", onVisibility));
  }

  // A stall that ends now, with the page's visibility while it lasted.
  withVisibility(stall) {
    const now = this.env.performance.now();
    return { ...stall, ...this.visibility.during(now - stall.ms, now) };
  }

  // A view is sent at once: the count should not wait for the minute.
  add(name, fields) {
    const event = checkedEvent(name, fields);
    if (event === null || !this.active) return;
    const count = (this.counts[name] ?? 0) + 1;
    this.counts[name] = count;
    if (count > (LIMITS[name] ?? DEFAULT_LIMIT) || this.total >= MAX_EVENTS) return;
    this.total++;
    this.outbox.push(event, this.env.epoch());
    if (name === "view") this.flush();
  }

  // An event the interface tracked (track.mjs): a seek gets how it was asked for, the
  // skirmish's start names the engine for the errors that follow, and its first picture ends
  // the load as a replay's does.
  tracked(name, fields) {
    if (name === "seek" && fields.via === undefined)
      return this.add(name, { ...fields, via: this.seekSource.via() });
    if (name === "skirmish_start") this.engine = { arch: fields.arch, build: fields.build };
    if (LOADED.has(name)) this.pictured = true;
    this.markLoad(name, fields);
    this.add(name, fields);
    if (name === "ui_ready") this.flush(); // as the first picture: sent before a later failure
  }

  markLoad(name, { arch }) {
    if (name === "skirmish_start") this.mark.begin(arch);
    if (name === "skirmish_loaded") this.mark.shown();
    if (name === "skirmish_end") this.mark.end();
  }

  // Sent at once: this page load may die as the last one did.
  tellLost(fields) {
    this.add("load_lost", fields);
    this.flush();
  }

  // The analytics beacon refused by a blocker is not the page's error.
  addError(entry, thrown) {
    if (entry.kind === "resource-error" && isBeacon(entry.url))
      return this.add("blocked", { what: "web_analytics" });
    if (entry.kind === "resource-error") return this.errors.resource(entry.tag, entry.url);
    this.errors.report(ERROR_KINDS[entry.kind] ?? "error", thrown ?? entry.message);
  }

  errorContext() {
    return {
      state: this.pageState(),
      step: stepNow() ?? undefined,
      position: this.player ? Math.round(this.position()) : undefined,
      since: Math.round(this.seconds()),
      ...this.engine,
    };
  }

  seconds() {
    return (this.env.performance.now() - this.opened) / 1000;
  }

  position() {
    const frames = this.player?.manifest.frames;
    return frames ? (this.player.frame - frames.first) / frames.perSecond : 0;
  }

  attachPlayer(player) {
    this.player = player;
    this.context.replay = replayIdOf(player.manifest);
    const open = openEvent(player.manifest);
    this.add(open.name, open);
    const now = () => this.env.performance.now();
    if (player.connection.value) this.watch.update(player.connection.value, now()); // as it is now
    this.stops.push(player.connection.listen((status) => this.watch.update(status, now())));
  }

  attachViewer(viewer, { choice }) {
    this.context.renderer = rendererName(choice);
    this.viewer = viewer;
    const previous = viewer.onLost;
    viewer.onLost = (lost) => {
      this.errors.report("device-lost", { message: lost?.reason ?? lost?.message ?? "lost" });
      previous?.(lost);
    };
  }

  // `lines()`: the engine's log so far (an array of lines), for the errors of a load or an engine.
  attachLog(lines) {
    this.errors.log = lines;
  }

  attachProfile(name) {
    this.profile = name;
  }

  attachSound(sound) {
    this.sound = () => (sound ? (sound.silent ? "off" : "on") : "none");
    this.muted = sound?.muted ?? null;
    sound?.onChange(() => this.soundChanged(sound));
  }

  // The sound was turned on or off (by the bar's button or the key), as against the
  // browser starting it or a problem noted.
  soundChanged(sound) {
    if (sound.muted === this.muted) return;
    this.muted = sound.muted;
    this.add("sound", { state: sound.muted ? "off" : "on" });
  }

  firstPicture(ms, spent) {
    const { env } = this;
    const now = env.performance.now();
    this.pictured = true;
    this.watch.picture(now);
    if (this.player) this.seeks = this.player.status(now).seeks; // the start was not a seek
    const picture = firstPictureEvent(ms, this.player?.connection.value, spent);
    this.add(picture.name, picture);
    this.flush(); // the opening goes at once: a page that fails later has sent it
  }

  failed(error) {
    this.over = true;
    this.mark.end();
    this.errors.report("load", error, { host: error?.host });
  }

  // Frames the browser calls long (Chromium's long-animation-frame entries), hidden or not:
  // each says whether the page was hidden when it began and how often that changed in it.
  watchLongFrames() {
    const { env } = this;
    try {
      const observer = env.observe((list) => {
        if (this.over) return;
        for (const entry of list.getEntries()) {
          const stall = frameStall(entry);
          if (stall)
            this.add("stall", {
              ...stall,
              position: Math.round(this.position()),
              ...this.visibility.during(entry.startTime, entry.startTime + entry.duration),
            });
        }
      });
      observer.observe({ type: "long-animation-frame", buffered: false });
      this.stops.push(() => observer.disconnect());
    } catch {
      // not in every browser
    }
  }

  send(url) {
    this.url = url;
    const { env } = this;
    this.delivery = new Delivery(url, {
      net: env.net,
      storage: env.storage,
      now: env.epoch,
      later: env.setTimeout,
    });
    this.delivery.resendStored();
    this.add("start", viewportOf(env.window));
    this.addEntry();
    this.addFileTries();
    this.watchTurns();
    claimLost(env, (fields) => this.tellLost(fields));
    const timer = env.setInterval(() => this.heartbeat(false), HEARTBEAT_MS);
    const onVisibility = () => (env.document.hidden ? this.hidden("hidden") : this.shown());
    const onHide = (event) => this.hidden(event?.persisted ? "bfcache" : "unload");
    env.document.addEventListener("visibilitychange", onVisibility);
    env.window.addEventListener("pagehide", onHide);
    this.stops.push(() => {
      env.clearInterval(timer);
      env.document.removeEventListener("visibilitychange", onVisibility);
      env.window.removeEventListener("pagehide", onHide);
    });
  }

  // A turn between portrait and landscape, not every resize.
  watchTurns() {
    const { env } = this;
    let last = viewportOf(env.window).orientation;
    const onResize = () => {
      const now = viewportOf(env.window);
      if (now.orientation === last) return;
      last = now.orientation;
      this.add("turn", { to: now.orientation, width: now.width, state: this.pageState() });
    };
    env.window.addEventListener("resize", onResize);
    this.stops.push(() => env.window.removeEventListener("resize", onResize));
  }

  pageState() {
    return this.pictured ? "shown" : "loading";
  }

  addEntry() {
    const { env } = this;
    const navigation = env.performance.getEntriesByType?.("navigation")?.[0]?.type;
    const { referrer } = env.document;
    const agent = env.navigator.userAgent;
    const entry = entryEvent(navigation, referrer, env.location?.origin, agent);
    this.add(entry.name, entry);
  }

  // Hidden or left: everything waiting goes at once.
  hidden(why) {
    if (why === "hidden") this.mark.refresh();
    else this.mark.end();
    const first = this.hiddenAt === null;
    if (first) this.hiddenAt = this.env.performance.now();
    if (first || why !== "hidden") this.add("leave", this.leaveFields(why));
    this.heartbeat(first);
    this.delivery?.leaving();
  }

  leaveFields(why) {
    return {
      why,
      seconds: round(this.watch.playedSeconds(this.env.performance.now()), 1),
      video: round(this.watch.videoSeconds(this.env.performance.now()), 1),
      position: this.player ? Math.round(this.position()) : undefined,
      since: Math.round(this.seconds()),
      step: this.pictured ? undefined : (stepNow() ?? undefined),
      mb: this.pictured ? undefined : megabytesCame(),
    };
  }

  shown() {
    if (this.hiddenAt === null) return;
    this.delivery?.back();
    this.mark.refresh();
    const away = Math.round((this.env.performance.now() - this.hiddenAt) / 1000);
    this.hiddenAt = null;
    this.add("back", { away });
  }

  // Files asked for again, before this reporter was there or since the last heartbeat.
  addFileTries() {
    for (const tries of toldTries(this.env.window).splice(0)) this.add("file_retry", tries);
  }

  heartbeat(hidden) {
    const watched = this.player ? this.watchEvent(hidden) : null;
    const something = watched && (watched.seconds > 0 || watched.seeks > 0);
    if (watched && (something || hidden)) this.add(watched.name, watched);
    this.perf();
    runSamples();
    this.zoom();
    this.addFileTries();
    this.errors.flushRepeats();
    this.flush();
  }

  perf() {
    const frames = this.frames.take();
    if (frames === null) return;
    const playback = this.viewer?.playback;
    this.add("perf", {
      ...frames,
      scale: this.viewer?.renderScale?.ratio, // canvas pixels per CSS pixel; none: the screen's
      dpr: round(this.env.window?.devicePixelRatio ?? 1, 2),
      speed: playback?.wantedSpeed,
      actual:
        typeof playback?.speedFactor === "number" ? round(playback.speedFactor, 2) : undefined,
    });
  }

  // Sampled at the heartbeat, never per frame.
  zoom() {
    const distance = this.viewer?.camera?.distance;
    if (!(distance > 0) || Math.abs(distance - this.zoomed) < this.zoomed * ZOOM_CHANGE) return;
    this.zoomed = distance;
    this.add("zoom", { distance: Math.round(distance) });
  }

  watchEvent(hidden) {
    const now = this.env.performance.now();
    const seeks = this.player.status(now).seeks;
    const buffer = this.player.connection.value;
    const downloaded = buffer?.bytesDownloaded ?? this.downloaded;
    const event = {
      name: "watch",
      seconds: this.watch.takeWatched(now),
      video: this.watch.takeVideo(now),
      position: Math.round(this.position()),
      speed: buffer?.speed ?? 1,
      seeks: seeks - this.seeks,
      sound: this.sound(),
      hidden,
      mbit: measuredMbit(buffer),
      kb: Math.round((downloaded - this.downloaded) / 1024),
    };
    this.seeks = seeks;
    this.downloaded = downloaded;
    return event;
  }

  // A batch past the byte budget is dropped and its events counted as dropped in the next.
  flush() {
    if (this.url === null || this.outbox.length === 0) return;
    this.context.profile = profileName(this.profile());
    const now = this.env.epoch();
    const admit = (bytes) =>
      this.batches < MAX_BATCHES && this.budget.take(bytes, now) && ++this.batches > 0;
    for (const { body, seq } of this.outbox.take(this.session, this.context, { admit }))
      this.delivery.send(`${this.session}:${seq}`, body);
  }

  // Off: nothing more is collected or sent, and what waits is dropped.
  stop() {
    this.active = false;
    for (const stop of this.stops.splice(0)) stop();
    this.outbox.clear();
    this.delivery?.discard();
    this.url = null;
  }
}
