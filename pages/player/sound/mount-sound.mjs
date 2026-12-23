// The page's sound: the viewer's Sound events played at the camera, the settings kept, and the
// browser's gesture rule: the first tap or key starts the sound unless it is off. Until then, and
// while muted, nothing is made, fetched or decoded (page-audio.mjs), and the stream leaves out
// its sound track (onAudible). BAR's music tracks are read with priority "low"; readMusic
// overrides read for them (watch/watch-music.mjs).

import { debugHandle } from "../debug/active.mjs";
import { soundCostSetting } from "../ui/settings.mjs";
import { seesUnit } from "../viewer/seen.mjs";
import { BattleLevel } from "./battle-level.mjs";
import { IdleRest } from "./idle-rest.mjs";
import { MusicPlayer } from "./music-player.mjs";
import { PageAudio } from "./page-audio.mjs";
import { SILENT_SPEED } from "./sound-engine.mjs";
import { EpochGate, freshPlays, soundEvents } from "./sound-events.mjs";
import { lasting, PROBLEM_TEXT, soundProblem } from "./sound-health.mjs";
import { loadSettings, resetSettings, saveSettings } from "./sound-settings.mjs";

const PRELOAD = 8; // sounds fetched before they are first played
const GESTURES = ["pointerdown", "keydown", "touchend"];
const PROBLEM_CHECK_MS = 1000;
const MAX_READ_GAP_MS = 1000; // play time counted between two reads, at most

// Clip space of a column-major view-projection matrix: x and y within w, in front of the camera.
export function inFrustum(m, [x, y, z]) {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  return cw > 0 && Math.abs(cx) <= cw && Math.abs(cy) <= cw;
}

export function preloadSet(assetList, count = PRELOAD) {
  return assetList.files
    .filter((f) => f.group === "sounds")
    .sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0))
    .slice(0, count)
    .map((f) => f.path);
}

export function listenerOf(camera) {
  return {
    eye: camera.eye,
    target: camera.target,
    distance: camera.distance,
    height: camera.eye[1] - camera.target[1],
  };
}

export function mountSound(viewer, options) {
  const settings = loadSettings();
  const cost = soundCostSetting({
    params: options.params ?? new URLSearchParams(globalThis.location?.search ?? ""),
    storage: options.storage,
    profile: options.profile,
    phone: options.phone,
    onRate: () => audio.restart(settings).then(() => audio.onStateChange()),
  });
  const audio = new PageAudio({
    ...options,
    preload: settings.effectsOn ? options.preload : [], // otherwise each is fetched at its first play
    voices: () => cost.voices.effective,
    sampleRate: () => cost.rate.effective,
    onVoices: (voices) =>
      debugHandle()?.note?.({ kind: "sound-voices", voices, why: cost.voices.why }),
  });
  audio.muted = settings.muted;
  const health = {
    startTried: false,
    playingMs: 0, // time played with the sound on
    lastRead: null,
    expectsSound: (options.preload ?? []).length > 0, // the recording lists sounds
  };
  const battle = new BattleLevel();
  listenToEvents(viewer, audio, settings, health, battle, options.seeking ?? (() => false));
  const music = new MusicPlayer({
    audio,
    read: (file) => (options.readMusic ?? options.read)(file, { priority: "low" }),
    volume: () => settings.master,
    enabled: () => settings.musicOn && !phoneAway(),
    send: options.sendMusic ?? (() => {}),
  });
  globalThis.document?.addEventListener("visibilitychange", () => music.sync());
  const idle = new IdleRest({ audio, music, paused: () => viewer.playback.paused });
  followFrames(viewer, audio, battle, idle);
  return controller(audio, settings, health, cost, music, options.onAudible ?? (() => {}));
}

// On a phone a page left behind falls silent, as a video does. On a computer its music goes on.
export const phoneAway = (env = globalThis) =>
  env.document?.hidden === true && env.matchMedia?.("(pointer: coarse)").matches === true;

function countPlayTime(viewer, health) {
  const now = performance.now();
  if (health.lastRead !== null && !viewer.playback.paused)
    health.playingMs += Math.min(MAX_READ_GAP_MS, now - health.lastRead);
  health.lastRead = now;
}

function followFrames(viewer, audio, battle, idle) {
  let last = performance.now();
  const tick = (now) => {
    const ms = Math.max(0, now - last);
    battle.recover(ms / 1000);
    last = now;
    if (audio.audible) {
      audio.engine.setBattleLevel(battle.value);
      audio.syncVoices();
      audio.engine.setListener(listenerOf(viewer.camera));
      audio.bank.pump();
      idle.frame(ms);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// A seek ends what is playing: a sound can last half a minute, and it belongs to the moment left.
// Nothing is played for its state frame or while seeking.
function listenToEvents(viewer, audio, settings, health, battle, seeking) {
  let items = null;
  const gate = new EpochGate();
  const inView = (position) => inFrustum(viewer.viewProjection, position);
  viewer.onEvents = (events, epoch) => {
    if (!audio.audible || !settings.effectsOn) {
      health.lastRead = null;
      return;
    }
    countPlayTime(viewer, health);
    const started = performance.now();
    items ??= viewer.soundItems();
    const engine = audio.engine;
    if (!gate.accept(epoch) || seeking()) {
      battle.reset();
      return engine.stopAll();
    }
    if (!items) return;
    engine.setItems(items);
    const speed = viewer.playback.paused ? 0 : viewer.playback.speedFactor;
    if (speed < SILENT_SPEED) battle.takeEvents(events, epoch, viewer.weaponDefs, inView);
    const plays = freshPlays(soundEvents(events, epoch));
    if (plays.length > 0)
      engine.play(plays, {
        // BAR plays an enemy unit's own sounds only while the player's team sees it
        inView: (p) => inView(p.position) && seesUnit(viewer, p.unit),
        speed,
      });
    engine.stats.ms += performance.now() - started; // the page's time for sound, per read
    engine.stats.reads++;
  };
}

function controller(audio, settings, health, cost, music, onAudible) {
  const listeners = new Set();
  let audible = false;
  const changed = () => {
    const effectsHeard = audio.audible && settings.effectsOn;
    if (effectsHeard !== audible) {
      audible = effectsHeard;
      onAudible(audible);
    }
    music.sync();
    for (const f of listeners) f();
  };
  audio.onStateChange = changed;
  const problem = () =>
    soundProblem({
      muted: settings.muted,
      startTried: health.startTried,
      state: audio.resting ? "running" : audio.state,
      bank: audio.bank?.stats ?? { failed: 0, loaded: 0 },
      events: audio.engine?.stats.events ?? 0,
      playingMs: health.playingMs,
      expectsSound: health.expectsSound && settings.effectsOn,
    });
  watchProblem(problem, changed);
  const start = () => {
    if (settings.muted || audio.state === "running" || audio.resting) return;
    health.startTried = true;
    audio.start(settings).then(changed, changed);
  };
  const onGesture = () => {
    start();
    if (audio.state === "running")
      for (const g of GESTURES) removeEventListener(g, onGesture, true);
  };
  for (const g of GESTURES) addEventListener(g, onGesture, true);
  const apply = () => {
    saveSettings(settings);
    audio.setVolumes(settings).then(changed, changed);
    if (!settings.muted) start();
    changed();
  };
  return {
    get silent() {
      return !audio.audible;
    },
    get muted() {
      return settings.muted;
    },
    setMuted(on) {
      settings.muted = on;
      apply();
    },
    isOn(name) {
      return settings[name];
    },
    setOn(name, on) {
      settings[name] = on;
      apply();
    },
    music,
    voices: cost.voices,
    sampleRate: cost.rate,
    volume(name) {
      return settings[name];
    },
    setVolume(name, value) {
      settings[name] = value;
      apply();
    },
    reset() {
      Object.assign(settings, resetSettings(settings));
      apply();
    },
    get problem() {
      return problem();
    },
    onChange(listener) {
      listeners.add(listener);
    },
    stats: () => ({ ...statsOf(audio), music: music.stats }),
  };
}

function watchProblem(problem, changed) {
  let reported = null;
  const settled = lasting(); // a context that wakes is not running for a moment
  const timer = setInterval(() => {
    const now = settled(problem());
    if (now === reported) return;
    reported = now;
    if (now) console.error(`sound: ${PROBLEM_TEXT[now]}`);
    changed();
  }, PROBLEM_CHECK_MS);
  timer.unref?.(); // Node, in tests: the check does not keep the process alive
}

const NO_STATS = { events: 0, played: 0, dropped: 0, notLoaded: 0, reads: 0, ms: 0 };
const NO_BANK = { requested: 0, loaded: 0, failed: 0, fetchedBytes: 0, decodedBytes: 0 };

function statsOf({ engine, bank, state, context }) {
  return {
    ...(engine?.stats ?? NO_STATS),
    voices: engine?.limiter.count ?? 0,
    state,
    sampleRate: context?.sampleRate ?? null,
    bank: {
      ...(bank?.stats ?? NO_BANK),
      cached: bank?.buffers.size ?? 0,
      error: bank?.lastError ?? null,
    },
  };
}
