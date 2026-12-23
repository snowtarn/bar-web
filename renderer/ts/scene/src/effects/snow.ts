// Snow over the maps BAR has it on (luaui/Widgets/gfx_snow.lua): layers of flakes, each filling a cube
// around the camera that repeats, sinking and drifting with the simulation's time. The flakes are made
// in the vertex shader (webgpu's shaders/snow.wgsl, webgl2's snow.vert): an instance is a layer.
import { FRAMES_PER_SECOND } from "../frame/playback-clock.ts";

/** Flakes a layer draws. (BAR draws twice as many at 1080p, and half of them with no light.) */
export const SNOW_FLAKES = 300;

/** Floats per layer: the cube's side, how far it has sunk, how far drifted on x and z; its number, 3 unused. */
export const SNOW_FLOATS = 8;

/** The words in a map's name that make it a snow map, and the one map they are wrong about (map_biomes.lua). */
const SNOWY =
  /argent strata|boreal falls|snow|frozen|cold|winter|ice|icy|arctic|frost|melt|glacier|glacial|mosh_pit|blindside|northernmountains|amarante|cervino|avalanche/;
const NOT_SNOWY = "sacrifice_v1";

/** BAR's kinds of flakes: how fast they sink ("gravity") and the side of their cube, in elmos. */
const KINDS = [
  { gravity: 50, side: 5500 },
  { gravity: 44, side: 5500 },
  { gravity: 58, side: 5500 },
  { gravity: 62, side: 6600 },
  { gravity: 47, side: 6600 },
  { gravity: 54, side: 6600 },
] as const;
const LAYERS_PER_KIND = 3;
/** Elmos a second a flake sinks for each unit of gravity. */
const SINKING = 1.5;
/** Elmos a second flakes drift: a light wind (the interface has none to read). */
const DRIFT = { x: 28, z: 16 } as const;

/** Whether BAR has it snow on the map named `name`. */
export function snowsOn(name: string): boolean {
  const lower = name.toLowerCase();
  return lower !== NOT_SNOWY && SNOWY.test(lower);
}

export class Snow {
  readonly data = new Float32Array(KINDS.length * LAYERS_PER_KIND * SNOW_FLOATS);
  count = 0;
  /** Off: a third of the flakes (low preset). */
  full = true;
  private readonly falls: boolean;

  constructor(mapName: string) {
    this.falls = snowsOn(mapName);
  }

  /** The layers at simulation time `time` (frames). */
  build(time: number): void {
    this.count = 0;
    if (!this.falls || !(time >= 0)) return;
    const seconds = time / FRAMES_PER_SECOND;
    const layers = KINDS.length * (this.full ? LAYERS_PER_KIND : 1);
    for (let i = 0; i < layers; i++) this.put(i, seconds);
    this.count = layers;
  }

  // Layer i. What it has moved is kept within its cube, which repeats: a float is exact enough then.
  private put(i: number, seconds: number): void {
    const { gravity, side } = KINDS[i % KINDS.length] as (typeof KINDS)[number];
    const at = i * SNOW_FLOATS;
    this.data[at] = side;
    this.data[at + 1] = (seconds * gravity * SINKING) % side;
    this.data[at + 2] = (seconds * DRIFT.x) % side;
    this.data[at + 3] = (seconds * DRIFT.z) % side;
    this.data[at + 4] = i;
  }
}
