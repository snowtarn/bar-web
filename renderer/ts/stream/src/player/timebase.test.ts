// The renderer's frame builder drawing what the player publishes, as
// on the watch page: seeks forward and back while playing and while paused, at
// speeds 0.25 to 16, pause and resume, an explosion played over again after a
// seek back. Time is simulated (a drawn frame every 1/60 s); the decoder runs
// in this process.
import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../../../scene/dist/camera/orbit-camera.js";
import { effectCensus } from "../../../scene/dist/effects/shot-instances.js";
import { FrameBuilder, type ViewSize } from "../../../scene/dist/frame/frame-builder.js";
import { InterfaceReader } from "../../../scene/dist/reader/interface-reader.js";
import { EVENT_RECORD_WORDS, EventType, EventWord } from "../../../scene/dist/reader/layout.js";
import { openLocal } from "../testing/local-player.ts";
import { FIRST, recording } from "../testing/recording.ts";
import type { StreamPlayer } from "./stream-player.ts";

const SIZE: ViewSize = { width: 320, height: 180, pixelRatio: 1 };
const TICK_MS = 1000 / 60;
const FRAMES = 600; // frames 100 .. 699
const BLAST = 400; // an explosion at this frame
const UNIT = 1; // unit 1 is at x = frame - FIRST + 1

// An explosion of radius 24 at frame BLAST (and nothing else).
function blastAt(n: number): Uint32Array {
  if (n !== BLAST) return new Uint32Array(0);
  const event = new Uint32Array(EVENT_RECORD_WORDS);
  const floats = new Float32Array(event.buffer);
  event[EventWord.frame] = n;
  event[EventWord.typeKindWeapon] = EventType.Explosion | (0xffff << 16);
  floats.set([500, 20, 500], EventWord.position);
  floats[EventWord.radius] = 24;
  return event;
}

const later = () => new Promise((resolve) => setTimeout(resolve, 1));

// The player and the renderer's builder on its block, ticked together like the
// page's animation frames, with the simulated time `now`.
class Session {
  readonly player: StreamPlayer;
  readonly builder: FrameBuilder;
  readonly camera = new OrbitCamera();
  private readonly requests: InterfaceReader; // the playback bar's requests
  now = 0;

  constructor(player: StreamPlayer) {
    this.player = player;
    this.builder = new FrameBuilder(new InterfaceReader(player.buffer, 0));
    this.requests = new InterfaceReader(player.buffer, 0);
    const { width, height, squareSize } = this.builder.heightmap;
    this.camera.fit(0, 0, (width - 1) * squareSize, (height - 1) * squareSize, 0);
  }

  static async open(): Promise<Session> {
    const player = await openLocal(recording(FRAMES, 60, { events: blastAt }));
    await player.start(0);
    const session = new Session(player);
    session.tick();
    return session;
  }

  // One animation frame: the player publishes what is due, the renderer draws.
  tick(): void {
    this.now += TICK_MS;
    this.player.tick(this.now);
    this.builder.build(this.now, this.camera, SIZE);
  }

  // Ticks (letting the decoder answer between them) until `until` holds.
  async until(until: () => boolean, most = 3000): Promise<void> {
    for (let i = 0; i < most && !until(); i++) {
      this.tick();
      await later();
    }
    assert.ok(until(), `not reached; player at ${this.player.frame}`);
  }

  async seconds(s: number, each: () => void = () => {}): Promise<void> {
    for (let i = 0; i < s * 60; i++) {
      this.tick();
      each();
      await later();
    }
  }

  // As `seconds` while playing, but the simulated time stands still until the decoder has a frame
  // ready: a busy machine changes nothing.
  async decodedSeconds(s: number, each: () => void): Promise<void> {
    for (let i = 0; i < s * 60; i++) {
      while (this.player.stats.queued === 0) await later();
      this.tick();
      each();
    }
  }

  async seek(frame: number): Promise<void> {
    await this.player.seek(frame, this.now);
    this.tick();
  }

  setPlayback(speed: number, paused: boolean): void {
    this.requests.writePlayback({ speed, paused });
  }

  // The time drawn now (frames) and where unit UNIT is drawn.
  drawn(): { time: number; x: number } {
    const { clock, mirror } = this.builder;
    const out = new Float32Array(7);
    mirror.interpolate(UNIT, clock.alpha(this.now), out, 0);
    return { time: clock.at(this.now), x: out[0] as number };
  }
}

// Frames of game time per drawn frame at `speed`.
const step60 = (speed: number) => (speed * 30) / 60;
const near = (a: number, b: number, within: number, what: string) =>
  assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, expected ${b} ± ${within}`);

// Where unit UNIT is at simulation time t (frames), as the recording has it.
const xAt = (t: number) => t - FIRST + UNIT;

test("after a seek back across an explosion it is drawn once when played again", async () => {
  const s = await Session.open();
  s.setPlayback(16, false);
  await s.until(() => s.drawn().time >= BLAST + 5);
  s.setPlayback(1, false);
  await s.seek(BLAST - 20);
  await s.until(() => s.drawn().time >= BLAST + 2);
  assert.deepEqual(effectCensus(s.builder.frame.effects, s.drawn().time), { live: 1, twice: 0 });
  s.player.close();
});

test("after a seek back to just after an explosion, the one republished with the seek is drawn once", async () => {
  const s = await Session.open();
  s.setPlayback(16, false);
  await s.until(() => s.drawn().time >= BLAST + 5);
  s.setPlayback(1, true);
  await s.seek(BLAST + 2);
  assert.deepEqual(effectCensus(s.builder.frame.effects, s.drawn().time), { live: 1, twice: 0 });
  s.player.close();
});

// Drift checks, on the clock: after each change of time while
// paused, units are drawn at the target frame and stay there.
test("seeks while paused, forward and back and to the same frame, are drawn at the target and hold", async () => {
  const s = await Session.open();
  await s.seconds(1);
  s.setPlayback(1, true);
  await s.seconds(0.2);
  for (const step of [200, -150, 10, 0, -1]) {
    const target = s.player.frame + step;
    await s.seek(target);
    const samples: number[] = [];
    await s.seconds(3, () => samples.push(s.drawn().x));
    assert.deepEqual(new Set(samples), new Set([xAt(target)]), `step ${step}`);
    assert.equal(s.drawn().time, target);
  }
  s.player.close();
});

for (const speed of [0.25, 1, 4, 16]) {
  test(`at speed ${speed}, seeks forward and back while playing: no jump, no creep`, async () => {
    const s = await Session.open();
    s.setPlayback(speed, false);
    await s.seconds(0.5);
    for (const step of [120, -90]) {
      const target = Math.min(s.player.frame + step, FIRST + FRAMES - 100);
      await s.seek(target);
      assert.deepEqual(s.drawn(), { time: target, x: xAt(target) }, "drawn at once at the target");
      let last = s.drawn().time;
      await s.seconds(1, () => {
        const { time, x } = s.drawn();
        assert.ok(Math.abs(x - xAt(time)) < 1e-3, "units where the time drawn has them");
        assert.ok(time >= last, "time does not go back");
        // a frame published a tick early moves the window on: at most one frame more
        assert.ok(time - last <= step60(speed) + 1, `a jump from ${last} to ${time}`);
        last = time;
      });
      assert.ok(last > target, "playing on");
      // no creep: the time drawn keeps up with what the player published
      // (which, in this test, the decoder's pace may hold back)
      assert.ok(
        s.player.frame - last <= 2 * step60(speed) + 2,
        `${last}, published ${s.player.frame}`,
      );
    }
    s.player.close();
  });
}

test("pause holds the units where they are drawn; resume goes on from there", async () => {
  const s = await Session.open();
  await s.seconds(1);
  s.setPlayback(1, true);
  s.tick();
  const held = s.drawn();
  const samples: number[] = [];
  await s.seconds(2, () => samples.push(s.drawn().x));
  assert.deepEqual(new Set(samples), new Set([held.x]));
  s.setPlayback(1, false);
  s.tick();
  const resumed = s.drawn();
  assert.ok(resumed.time - held.time <= 0.5 + 1e-6, "no jump on resuming");
});

test("a speed changed mid-interpolation goes on from the time drawn, at the new speed", async () => {
  const s = await Session.open();
  await s.seconds(1);
  s.setPlayback(0.25, false);
  s.tick();
  const from = s.drawn().time;
  let last = from;
  await s.decodedSeconds(2, () => {
    const { time } = s.drawn();
    assert.ok(time >= last && time - last <= step60(0.25) + 1, `${last} to ${time}`);
    last = time;
  });
  near(last - from, 15, 1.5, "two seconds at speed 0.25");
});

test("while playing at speed 1, most frames drawn are between two simulation frames", async () => {
  const s = await Session.open();
  await s.seconds(0.5);
  let between = 0;
  await s.decodedSeconds(2, () => {
    const alpha = s.builder.clock.alpha(s.now);
    if (alpha > 0 && alpha < 1) between++;
  });
  assert.ok(between >= 50, `${between} of 120`);
});

test("after a seek back the details are asked again and given out for the time now", async () => {
  const s = await Session.open();
  s.builder.details.ask(3);
  s.setPlayback(4, false);
  await s.until(() => (s.builder.details.answer()?.frame ?? 0) >= 220);
  await s.seek(150);
  assert.ok((s.builder.details.answer()?.frame ?? 0) <= 150);
  await s.until(() => s.builder.details.answer() !== null);
  assert.ok((s.builder.details.answer()?.frame ?? 999) <= s.player.frame);
});

test("after a seek the minimap's dots are where the frame has the units", async () => {
  const s = await Session.open();
  s.builder.minimap.place = { x: 0, y: 0, width: 64, height: 64 };
  await s.seconds(1);
  s.setPlayback(1, true);
  await s.seek(500);
  const dots = s.builder.minimap;
  const xs = Array.from({ length: dots.count }, (_, i) => dots.dots[i * 4] as number);
  assert.ok(xs.includes(xAt(500)), `${xs}`);
});
