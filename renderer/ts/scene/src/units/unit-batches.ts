import { type Growable, grown } from "../frame/growth.ts";
import { put } from "../math/put.ts";
import { Flags } from "../reader/layout.ts";
import { BuildTimes } from "./build-times.ts";
import type { Casters } from "./casters.ts";
import {
  drawnAsIcon,
  type IconRule,
  type IconShape,
  iconHalfPixels,
  iconMultiplier,
  iconsOff,
  overlayAlpha,
} from "./icon-rule.ts";
import { type InstanceRanges, makeRanges, markPartly } from "./instance-ranges.ts";
import { LevelBlends, MOST_BLENDS, restOf } from "./level-blends.ts";
import { LEVEL_SLOTS, LevelChoice, OWN_MODEL } from "./level-choice.ts";
import { ellipsoidSpan, PickRay } from "./pick-ray.ts";
import { ShadowRanges } from "./shadow-ranges.ts";
import { Bar, type BarSource, MOST_REPORTED, NO_BARS } from "./unit-bars.ts";
import { NO_STATES, type StateSource } from "./unit-states.ts";
import { FULL_VIEW, Seen, type Visibility } from "./unit-visibility.ts";
import { teamAndWear, teamWearAndUnit, type WearRule, wearOf } from "./unit-wear.ts";

// Per frame, on the CPU: which units are drawn, and how. A unit outside the view
// is skipped. A unit whose definition has a model is drawn as that model when it
// is large enough on screen, as a marker when it is small, and as both in a band
// between, where the two are dissolved into each other pixel by pixel (the
// shaders keep a pixel of the model where a 4x4 ordered-dither threshold is
// below `fade`, and the marker's pixel elsewhere), so the switch never pops.
// Units without a model keep a box (or its marker).
//
// Model instances are written grouped by definition (a counting sort), so each
// definition is one instanced draw; nothing is allocated per frame.
//
// Units are placed by their orientation quaternion; a unit under
// construction carries its model's draw height (the engine's CalcDrawHeight:
// top - bottom), which the shader's nanoframe measures heights by;
// a damaged unit drawn large enough on
// screen gets a health bar above it (none in an overview, where units are small).
//
// A unit whose icon is loaded follows the engine's icon rule instead of
// the marker (icon-rule.ts): far and small, it is its icon alone; otherwise its
// model, with its icon over it, fading, until the camera is near.
//
// In one ally team's view (unit-visibility.ts) units it cannot see are not
// drawn, radar contacts are icons where its radar places them, ghosts get no bar.
//
// A paralysed or cloaked unit (unit-states.ts) in sight is drawn so, as BAR draws it: its state
// takes the build progress's place in the instance. Cloaked units have ranges of their own, as
// they are blended over the picture and cast no shadow.
//
// Where models have levels of detail (level-choice.ts; `detail` says whether they are used), the
// instances are grouped by definition and level, each in use a draw of its own. A unit that changes
// its level is drawn at both for a moment (level-blends.ts).
//
// A damaged unit in sight is drawn worn (unit-wear.ts), packed above the team in its model instance.

/** Floats per instance, in both arrays. */
export const INSTANCE_FLOATS = 12;
/** Floats per health bar. */
export const BAR_FLOATS = 8;

/** Vertices per bar: frame, fill and three glyph quads of six. */
export const BAR_VERTICES = 30;
/** Floats per icon: x y z team, half size, alpha, cell, selected (1: drawn highlighted) or UNTINTED. */
export const ICON_FLOATS = 8;
/** In place of `selected`: a picture in its own colours, not its team's. */
export const UNTINTED = 2;

/**
 * The model's diameter on screen, in multiples of the marker size, from which a
 * damaged unit gets a health bar.
 */
export const BAR_MIN_MARKERS = 4;
/** The same for the bars the page reports, which stand over a unit for long: none from afar. */
export const REPORTED_MIN_MARKERS = 6;
/** The draw height of a unit that is built (no nanoframe): above any model. */
export const UNCUT = 1e9;

/**
 * The model's diameter on screen, in multiples of the marker size, at which the
 * model starts to show (LOD_START) and has replaced the marker (LOD_END).
 */
export const LOD_START = 1;
export const LOD_END = 2;

/** What `build` needs of the units (UnitMirror has it). */
export interface UnitSource {
  readonly frame?: number; // simulation time, when known
  readonly count: number;
  readonly ids: Uint32Array;
  readonly team: Uint8Array;
  readonly def: Uint16Array;
  readonly flags: Uint8Array; // the records' flags (layout.ts Flags)
  readonly health: Float32Array; // 0..1, by id
  readonly built: Float32Array; // build progress 0..1, by id
  /** Writes x, y, z and the orientation quaternion of unit `id` at out[at .. at + 7]. */
  interpolate(id: number, alpha: number, out: Float32Array, at: number): void;
}

/** Where each unit's piece transforms are (UnitPoses has it). */
export interface PoseSource {
  baseOf(id: number, def: number): number;
}

const NO_POSES: PoseSource = { baseOf: () => 0 };

/** Per unit definition id: whether it has a model on the GPU, and its bounding sphere. */
export class DefShapes {
  hasModel: Uint8Array;
  centreY: Float32Array; // above the unit's base
  radius: Float32Array; // around (0, centreY, 0), whatever the orientation
  bottom: Float32Array; // the model's lowest and highest point, model space y
  top: Float32Array;
  /** The model's box, model space: centre x y z, half sizes x y z (per definition; see hasBox). */
  box: Float32Array;
  hasBox: Uint8Array;
  /** 1 for a factory definition: a unit inside one is picked before the factory (the engine's rule). */
  factory: Uint8Array;
  /** 1 for a definition whose damage its enemies are not shown (BAR's hideDamage: commanders). */
  hidesDamage: Uint8Array;
  /** How a definition's units wear with damage (none: not at all). */
  readonly wear: (WearRule | undefined)[] = [];

  constructor(count: number) {
    this.hasModel = new Uint8Array(count);
    this.centreY = new Float32Array(count);
    this.radius = new Float32Array(count);
    this.bottom = new Float32Array(count);
    this.top = new Float32Array(count);
    this.box = new Float32Array(count * BOX_FLOATS);
    this.hasBox = new Uint8Array(count);
    this.factory = new Uint8Array(count);
    this.hidesDamage = new Uint8Array(count);
  }

  /**
   * A definition's model box from its lowest and highest corners (model space), its half sizes
   * times `scale` (BAR enlarges selection volumes): what clicks pick by.
   */
  setBox(def: number, min: readonly number[], max: readonly number[], scale = 1): void {
    for (let k = 0; k < 3; k++) {
      const [lo, hi] = [min[k] as number, max[k] as number];
      this.box[def * BOX_FLOATS + k] = (lo + hi) / 2;
      this.box[def * BOX_FLOATS + 3 + k] = Math.max(((hi - lo) / 2) * scale, MIN_HALF);
    }
    this.hasBox[def] = 1;
  }

  /** How far a definition's model reaches sideways from its middle axis, x or z (0: no box). */
  reachOf(def: number): number {
    if (this.hasBox[def] !== 1) return 0;
    const at = def * BOX_FLOATS;
    const side = (k: number) =>
      Math.abs(this.box[at + k] as number) + (this.box[at + 3 + k] as number);
    return Math.max(side(0), side(2));
  }

  /** Definitions it has room for. */
  get count(): number {
    return this.hasModel.length;
  }

  /** A definition's sphere: the model's (centre and radius, model space), and its height range. */
  set(
    def: number,
    centre: readonly number[],
    radius: number,
    hasModel: boolean,
    bottom = (centre[1] as number) - radius,
    top = (centre[1] as number) + radius,
  ): void {
    this.hasModel[def] = hasModel ? 1 : 0;
    this.centreY[def] = centre[1] as number;
    this.radius[def] = radius + Math.hypot(centre[0] as number, centre[2] as number);
    this.bottom[def] = bottom;
    this.top[def] = top;
  }
}

/** Floats per definition in DefShapes.box. */
export const BOX_FLOATS = 6;
// A model box is never thinner than this (elmos, half size), so a flat model can be hit.
const MIN_HALF = 1;

export interface LodView {
  viewProjection: Float32Array; // column-major, clip depth 0..1
  pixelsPerUnit: number; // pixels per world unit at distance 1
  markerPixels: number; // the marker's size in pixels; 0: no markers, models at any size
  // For icons (none without them): the view in pixels, the long side their size is a fraction
  // of (icon-rule.ts iconSide), and the camera's distance to the ground it looks at.
  viewWidth?: number;
  viewHeight?: number;
  iconSide?: number;
  groundDistance?: number;
  casters?: Casters; // what beside the view is drawn for its shadow (none if absent)
  now?: number; // the frame's time, ms (0 if absent)
  icons?: IconRule; // the icon rule's numbers (the engine's default if absent)
}

/** Per unit definition id: its icon's cell in the atlas (-1: none yet) and its shape. */
export interface IconSource {
  readonly cell: Int32Array;
  readonly shapes: readonly (IconShape | null)[];
  /** The engine's default icon's cell (radar contacts of unknown type), -1: none. */
  readonly defaultCell?: number;
}

const NO_ICONS: IconSource = { cell: new Int32Array(0), shapes: [] };
const RADAR_SHAPE: IconShape = { size: 1, radiusAdjust: false, isDefault: true, radius: 0 };

// How a unit is drawn this frame.
const SKIP = 0;
const MODEL = 1;
const BOTH = 2; // the model and its marker, dissolved into each other
const MARKER = 3; // the marker of a unit with a model
const BOX = 4; // no model: a box, or its marker when small
const ICON = 5; // its icon alone

const drawsModel = (kind: number) => kind === MODEL || kind === BOTH;
const drawsOther = (kind: number) => kind >= BOTH && kind <= BOX;
// The marker size the diameters are measured in.
export const markerPixelsOf = (view: LodView) =>
  view.markerPixels > 0 ? view.markerPixels : MARKER_PIXELS_FOR_BARS;

export class UnitBatches implements Growable {
  /**
   * Model instances, by definition: x y z team (with the wear, teamAndWear), orientation (4), fade (above 1: restOf), the
   * model's draw height while under construction (UNCUT once built), first piece in
   * the palette, build progress (once built the unit's state, unitLook).
   */
  models: Float32Array;
  /** Boxes and markers: x y z team, orientation (4), definition, marker only (0/1), fade of the model, build progress. */
  others: Float32Array;
  /** Bars: x y z (the bar's centre) value, width (world units), team, row (0 top), Bar. */
  bars: Float32Array;
  barCount = 0;
  readonly buildTimes = new BuildTimes();
  /** Icons: x y z (the unit's middle) team, half size (pixels), alpha, atlas cell, selected. */
  icons: Float32Array;
  iconCount = 0;
  /** Off: no icons, far units are markers. */
  showIcons = true;
  /** On: every model instance has its unit's own number (teamWearAndUnit), for looks that make units differ. */
  numbered = false;
  /** Whether a built unit's instance says how high its model is, below 0 in place of UNCUT. */
  measured = false;
  /** Whether unit `id` is selected: its icon is drawn highlighted (the frame builder's selection). */
  selected: (id: number) => boolean = () => false;
  /** The units that are paralysed or cloaked. */
  states: StateSource = NO_STATES;
  /** The bars the page reports of units: shields, reloads, stockpiles, captures. */
  reported: BarSource = NO_BARS;
  /** Off: no health bars (for comparisons). */
  showBars = true;
  /** (definition, first instance, instance count) per drawn definition (and level). */
  readonly ranges: Uint32Array;
  readonly levels: Uint8Array;
  readonly partly: Uint8Array;
  rangeCount = 0;
  /** The level of detail each unit's model is drawn at. */
  readonly detail: LevelChoice;
  private readonly blends = new LevelBlends();
  /** The same of the cloaked units, whose instances follow the others'. */
  readonly cloaked: InstanceRanges;
  /** Those of the ranges that are drawn into the shadow map. */
  readonly casting: ShadowRanges;
  modelCount = 0;
  otherCount = 0;
  culled = 0;
  /** Units drawn as a model in this build that were not in the one before: fresh[0 .. freshCount). */
  fresh: Uint32Array;
  freshCount = 0;
  private modelAt: Uint32Array; // per unit id: the last build that drew it as a model
  private builds = 1; // above any stamp: no unit was drawn before the first build
  private kind: Uint8Array;
  private seen: Uint8Array; // Seen.* by index
  private readonly radarAt = new Float32Array(3);
  private readonly screen = new Float32Array(4);
  private readonly ray = new PickRay();
  private readonly span = new Float64Array(2);
  private readonly best = { id: -1, factory: false, ingress: 0, egress: 0 };
  private fade: Float32Array;
  private place: Float32Array;
  private diameter: Float32Array; // on screen, in markers
  private iconAlpha: Float32Array; // 0: no icon
  private iconHalf: Float32Array; // pixels
  private radarCell: Int32Array; // the icon cell of a radar contact
  private scale: Float32Array; // pixels per elmo at the unit's nearest point
  private levelOf: Uint8Array;
  private share: Float32Array; // how much of the model its level shows (level-blends.ts)
  private levelsPerDef = 1;
  private perDef: Uint32Array; // levelsPerDef counts per definition
  private cloakedPerDef: Uint32Array;
  private partlyPerDef: Uint8Array; // as perDef: 1 where a model is dissolved into its marker or another level
  private readonly planes = new Float32Array(24);

  constructor(slots: number, maxDefs: number) {
    this.models = new Float32Array((slots + MOST_BLENDS) * INSTANCE_FLOATS);
    this.others = new Float32Array(slots * INSTANCE_FLOATS);
    this.buildTimes.reserveIds(slots);
    this.bars = new Float32Array(slots * BARS_PER_UNIT * BAR_FLOATS);
    this.icons = new Float32Array(slots * ICON_FLOATS);
    this.iconAlpha = new Float32Array(slots);
    this.iconHalf = new Float32Array(slots);
    this.radarCell = new Int32Array(slots);
    this.ranges = new Uint32Array(maxDefs * LEVEL_SLOTS * 3);
    this.levels = new Uint8Array(maxDefs * LEVEL_SLOTS);
    this.partly = new Uint8Array(maxDefs * LEVEL_SLOTS);
    this.cloaked = {
      ranges: new Uint32Array(maxDefs * LEVEL_SLOTS * 3),
      rangeCount: 0,
      levels: new Uint8Array(maxDefs * LEVEL_SLOTS),
    };
    this.detail = new LevelChoice(maxDefs);
    this.casting = new ShadowRanges(maxDefs, this.detail);
    this.scale = new Float32Array(slots);
    this.levelOf = new Uint8Array(slots);
    this.share = new Float32Array(slots);
    this.kind = new Uint8Array(slots);
    this.seen = new Uint8Array(slots);
    this.fresh = new Uint32Array(slots);
    this.modelAt = new Uint32Array(slots);
    this.fade = new Float32Array(slots);
    this.place = new Float32Array(slots * PLACE);
    this.diameter = new Float32Array(slots);
    this.perDef = new Uint32Array(maxDefs);
    this.cloakedPerDef = new Uint32Array(maxDefs);
    this.partlyPerDef = new Uint8Array(maxDefs);
  }

  /** Makes room for `slots` units in a frame (the instances and what is made per unit drawn). */
  reserve(slots: number): void {
    this.models = grown(this.models, slots + MOST_BLENDS, INSTANCE_FLOATS);
    this.others = grown(this.others, slots, INSTANCE_FLOATS);
    this.bars = grown(this.bars, slots * BARS_PER_UNIT, BAR_FLOATS);
    this.icons = grown(this.icons, slots, ICON_FLOATS);
    this.iconAlpha = grown(this.iconAlpha, slots);
    this.iconHalf = grown(this.iconHalf, slots);
    this.radarCell = grown(this.radarCell, slots);
    this.kind = grown(this.kind, slots);
    this.seen = grown(this.seen, slots);
    this.fresh = grown(this.fresh, slots);
    this.fade = grown(this.fade, slots);
    this.place = grown(this.place, slots, PLACE);
    this.diameter = grown(this.diameter, slots);
    this.scale = grown(this.scale, slots);
    this.levelOf = grown(this.levelOf, slots);
    this.share = grown(this.share, slots);
  }

  /** Draws models that have levels of detail with an error of `pixels` at most (0: all as their own model). */
  setDetail(pixels: number): void {
    const levels = pixels > 0 ? LEVEL_SLOTS : 1;
    if (pixels > 0) this.detail.tolerance = pixels;
    if (levels === this.levelsPerDef) return;
    const defs = this.perDef.length / this.levelsPerDef;
    this.levelsPerDef = levels;
    this.perDef = new Uint32Array(defs * levels);
    this.cloakedPerDef = new Uint32Array(defs * levels);
    this.partlyPerDef = new Uint8Array(defs * levels);
  }

  /** Makes room for unit ids below `slots`. */
  reserveIds(slots: number): void {
    this.buildTimes.reserveIds(slots);
    this.modelAt = grown(this.modelAt, slots);
    this.detail.reserveIds(slots);
    this.blends.reserveIds(slots);
  }

  build(
    units: UnitSource,
    alpha: number,
    shapes: DefShapes,
    view: LodView,
    poses: PoseSource = NO_POSES,
    icons: IconSource = NO_ICONS,
    visibility: Visibility = FULL_VIEW,
  ): void {
    frustumPlanes(view.viewProjection, this.planes);
    this.perDef.fill(0);
    this.cloakedPerDef.fill(0);
    this.partlyPerDef.fill(0);
    this.casting.begin();
    this.detail.begin();
    this.blends.begin(view.now ?? 0);
    this.culled = 0;
    this.freshCount = 0;
    const build = ++this.builds;
    let others = 0;
    for (let i = 0; i < units.count; i++) {
      const id = units.ids[i] as number;
      units.interpolate(id, alpha, this.place, i * PLACE);
      const def = units.def[id] as number;
      const seen = visibility.modeOf(id, units.team[id] as number);
      this.seen[i] = seen;
      let kind = seen === Seen.Hidden ? SKIP : this.classify(i, def, shapes, view);
      this.iconAlpha[i] = 0;
      if (seen === Seen.Radar) kind = this.classifyRadar(i, id, kind, def, view, icons, visibility);
      else if (
        this.showIcons &&
        !iconsOff(view.icons) &&
        kind !== SKIP &&
        kind !== BOX &&
        builtOf(units, id) >= 1
      )
        kind = this.classifyIcon(i, kind, def, shapes, view, icons);
      this.kind[i] = kind;
      if (drawsModel(kind)) {
        this.countModel(i, id, def, kind);
        this.casting.add(def, (this.diameter[i] as number) * markerPixelsOf(view));
        this.stampModel(units.ids[i] as number, build);
      }
      if (drawsOther(kind)) others++;
      if (kind === SKIP) this.culled++;
    }
    const levels = this.levelsPerDef;
    const opaque = makeRanges(this, this.perDef, 0, 0, levels);
    markPartly(this, this.partlyPerDef, levels);
    this.modelCount = makeRanges(this.cloaked, this.cloakedPerDef, 0, opaque, levels);
    this.casting.take(this, view.casters?.stretch ?? 1);
    this.otherCount = others;
    this.write(units, poses, shapes);
    this.barCount = this.showBars ? this.writeBars(units, shapes, visibility) : 0;
    this.iconCount = this.writeIcons(units, shapes, icons);
  }

  // How far unit `id` (slot i) is drawn cloaked: only in sight, as nothing else is known of it.
  private cloakAt(i: number, id: number): number {
    return this.seen[i] === Seen.Visible ? this.states.cloakOf(id) : 0;
  }

  private paralysisAt(i: number, id: number): number {
    return this.seen[i] === Seen.Visible ? this.states.paralysisOf(id) : 0;
  }

  // The counts per definition that unit `id` (slot i) is counted in when drawn as a model.
  private countsFor(i: number, id: number): Uint32Array {
    return this.cloakAt(i, id) > 0 ? this.cloakedPerDef : this.perDef;
  }

  // Chooses the level unit `id` (slot i) is drawn at and counts its instance, or two of them.
  private countModel(i: number, id: number, def: number, kind: number): void {
    const counts = this.countsFor(i, id);
    this.levelOf[i] = OWN_MODEL;
    this.share[i] = 1;
    if (this.levelsPerDef > 1) {
      const level = this.detail.choose(id, def, this.scale[i] as number);
      this.levelOf[i] = level;
      this.share[i] = this.blends.share(id, level, kind === MODEL && this.drawnBefore(id));
      if ((this.share[i] as number) < 1) {
        const before = this.countAt(def, this.blends.before(id));
        counts[before]++;
        this.partlyPerDef[before] = 1;
      }
    }
    const at = this.countAt(def, this.levelOf[i] as number);
    counts[at]++;
    if ((this.share[i] as number) < 1 || (this.fade[i] as number) < 1) this.partlyPerDef[at] = 1;
  }

  private drawnBefore(id: number): boolean {
    return this.modelAt[id] === this.builds - 1;
  }

  // Where the instances of a definition and level are counted.
  private countAt(def: number, level: number): number {
    return def * this.levelsPerDef + level;
  }

  /** Whether the last build drew unit `id` as a model (UnitPoses poses only those). */
  has(id: number): boolean {
    return this.modelAt[id] === this.builds;
  }

  /** The definition of box or marker `n` of the last build. */
  otherDef(n: number): number {
    return this.others[n * INSTANCE_FLOATS + 8] as number;
  }

  private stampModel(id: number, build: number): void {
    if (id >= this.modelAt.length) return;
    if (this.modelAt[id] !== build - 1) this.fresh[this.freshCount++] = id;
    this.modelAt[id] = build;
  }

  // A radar contact: an icon where the view's radar places it (the unit's own
  // icon if the view knows its type, else the default one), whatever its size;
  // a marker while that icon is not loaded.
  private classifyRadar(
    i: number,
    id: number,
    kind: number,
    def: number,
    view: LodView,
    icons: IconSource,
    visibility: Visibility,
  ): number {
    if (visibility.radarError(id, this.radarAt, 0))
      for (let k = 0; k < 3; k++)
        this.place[i * PLACE + k] =
          (this.place[i * PLACE + k] as number) + (this.radarAt[k] as number);
    if (kind === SKIP) return SKIP;
    const known = visibility.knowsType(id);
    const cell = known ? (icons.cell[def] ?? -1) : (icons.defaultCell ?? -1);
    const shape = known ? (icons.shapes[def] ?? RADAR_SHAPE) : RADAR_SHAPE;
    const { iconSide } = view;
    if (cell < 0 || iconSide === undefined || iconsOff(view.icons)) {
      this.fade[i] = 0;
      return MARKER;
    }
    const multiplier = iconMultiplier(shape);
    this.iconHalf[i] = iconHalfPixels(iconSide, multiplier, view.icons);
    this.iconAlpha[i] = 1;
    this.radarCell[i] = cell;
    return ICON;
  }

  // For a unit with a model whose icon is loaded: the engine's icon rule
  // decides between its icon alone and its model (with the icon over it, faded).
  private classifyIcon(
    i: number,
    kind: number,
    def: number,
    shapes: DefShapes,
    view: LodView,
    icons: IconSource,
  ): number {
    const cell = icons.cell[def] ?? -1;
    const shape = icons.shapes[def];
    if (cell < 0 || !shape) return kind;
    const { iconSide, groundDistance } = view;
    if (iconSide === undefined || groundDistance === undefined) return kind;
    this.fade[i] = 1;
    const multiplier = iconMultiplier(shape);
    const half = iconHalfPixels(iconSide, multiplier, view.icons);
    const radiusPixels = this.enginePixels(i, shape.radius, shapes.radius[def] as number, view);
    this.iconHalf[i] = half;
    if (drawnAsIcon(radiusPixels, half, groundDistance, multiplier, view.icons)) {
      this.iconAlpha[i] = 1;
      return ICON;
    }
    this.iconAlpha[i] = overlayAlpha(groundDistance, multiplier, view.icons);
    return MODEL;
  }

  // The engine's radius of unit i on screen in pixels: its drawn diameter
  // (classify, of the model's bounds, `modelRadius`) scaled to `radius`.
  private enginePixels(i: number, radius: number, modelRadius: number, view: LodView): number {
    const pixelsPerElmo = ((this.diameter[i] as number) * markerPixelsOf(view)) / 2 / modelRadius;
    return radius * pixelsPerElmo;
  }

  // The icons of the units that are icons, or whose model has one over it; returns how many.
  private writeIcons(units: UnitSource, shapes: DefShapes, icons: IconSource): number {
    let n = 0;
    for (let i = 0; i < units.count; i++) {
      const alpha = this.iconAlpha[i] as number;
      if (alpha <= 0) continue;
      const id = units.ids[i] as number;
      const def = units.def[id] as number;
      const p = i * PLACE;
      const at = n++ * ICON_FLOATS;
      put(
        this.icons,
        at,
        this.place[p] as number,
        (this.place[p + 1] as number) + (shapes.centreY[def] as number),
        this.place[p + 2] as number,
        units.team[id] as number,
      );
      const cell =
        this.seen[i] === Seen.Radar ? (this.radarCell[i] as number) : (icons.cell[def] as number);
      put(this.icons, at + 4, this.iconHalf[i] as number, alpha, cell, this.selected(id) ? 1 : 0);
    }
    return n;
  }

  private classify(i: number, def: number, shapes: DefShapes, view: LodView): number {
    const known = def < shapes.radius.length;
    const radius = known && shapes.hasModel[def] ? (shapes.radius[def] as number) : 0;
    const centreY = known ? (shapes.centreY[def] as number) : 0;
    const p = this.place;
    const x = p[i * PLACE] as number;
    const y = (p[i * PLACE + 1] as number) + centreY;
    const z = p[i * PLACE + 2] as number;
    // Boxes and markers are culled by a sphere the size of the marker at least.
    const m = view.viewProjection;
    const w =
      (m[3] as number) * x + (m[7] as number) * y + (m[11] as number) * z + (m[15] as number);
    const markerRadius = (view.markerPixels * Math.max(w, 1e-3)) / view.pixelsPerUnit;
    if (
      !insideFrustum(this.planes, x, y, z, Math.max(radius, markerRadius, 1)) &&
      !(radius > 0 && view.casters?.castsInto(this.planes, x, y, z, radius))
    )
      return SKIP;
    this.fade[i] = 0;
    this.diameter[i] = 0;
    if (radius === 0) return BOX;
    this.fade[i] = 1;
    const diameter = (2 * radius * view.pixelsPerUnit) / Math.max(w, 1e-3) / markerPixelsOf(view);
    this.diameter[i] = diameter;
    this.scale[i] = view.pixelsPerUnit / Math.max(Math.abs(w) - radius, radius);
    if (view.markerPixels <= 0 || iconsOff(view.icons)) return MODEL; // no icon-like marker
    const fade = (diameter - LOD_START) / (LOD_END - LOD_START);
    this.fade[i] = Math.min(1, Math.max(0, fade));
    if (fade >= 1) return MODEL;
    return fade <= 0 ? MARKER : BOTH;
  }

  // Ranges of the model instances by definition; returns how many there are.
  private write(units: UnitSource, poses: PoseSource, shapes: DefShapes): void {
    let other = 0;
    for (let i = 0; i < units.count; i++) {
      const kind = this.kind[i] as number;
      if (kind === SKIP) continue;
      const id = units.ids[i] as number;
      const def = units.def[id] as number;
      const team = units.team[id] as number;
      const fade = this.fade[i] as number;
      const built = builtOf(units, id);
      if (drawsModel(kind)) {
        const share = this.share[i] as number;
        const level = this.levelOf[i] as number;
        this.writeModel(i, level, share < 1 ? share : fade, units, poses, shapes);
        if (share < 1)
          this.writeModel(i, this.blends.before(id), restOf(share), units, poses, shapes);
      }
      if (drawsOther(kind)) {
        const at = other++ * INSTANCE_FLOATS;
        this.copyPlace(i, team, this.others, at);
        put(this.others, at + 8, def, kind === BOX ? 0 : 1, fade, built);
      }
    }
  }

  // The next instance of slot i's definition at `level`.
  private writeModel(
    i: number,
    level: number,
    fade: number,
    units: UnitSource,
    poses: PoseSource,
    shapes: DefShapes,
  ): void {
    const id = units.ids[i] as number;
    const def = units.def[id] as number;
    const built = builtOf(units, id);
    const next = this.countsFor(i, id);
    const at = (next[this.countAt(def, level)]++ as number) * INSTANCE_FLOATS;
    this.copyPlace(i, this.wornTeam(i, units, shapes), this.models, at);
    put(
      this.models,
      at + 8,
      fade,
      this.measured && built >= 1 ? -drawHeight(shapes, def, 0) : drawHeight(shapes, def, built),
      poses.baseOf(id, def),
      unitLook(built, this.paralysisAt(i, id), this.cloakAt(i, id)),
    );
  }

  // Unit i's team with its wear, which is known only in sight.
  private wornTeam(i: number, units: UnitSource, shapes: DefShapes): number {
    const id = units.ids[i] as number;
    const team = units.team[id] as number;
    const rule = shapes.wear[units.def[id] as number];
    const worn = rule && this.seen[i] === Seen.Visible;
    const wear = worn ? wearOf(rule, units.health[id] as number, builtOf(units, id)) : 0;
    return this.numbered ? teamWearAndUnit(team, wear, id) : teamAndWear(team, wear, id);
  }

  // The bars above each unit drawn as its model and at least BAR_MIN_MARKERS markers
  // across, as BAR's gui_healthbars_gl4 has them: the unit's own, unless it is an enemy's
  // that hides its damage, and then those the page reports (unit-bars.ts); returns how many.
  private writeBars(units: UnitSource, shapes: DefShapes, visibility: Visibility): number {
    let n = 0;
    for (let i = 0; i < units.count; i++) {
      if (!drawsModel(this.kind[i] as number) || (this.diameter[i] as number) < BAR_MIN_MARKERS)
        continue;
      if (this.seen[i] !== Seen.Visible) continue; // a ghost's health is not known
      const id = units.ids[i] as number;
      const hidden =
        shapes.hidesDamage[units.def[id] as number] === 1 &&
        !visibility.owns(units.team[id] as number);
      let row = hidden ? 0 : this.writeOwnBars(n, i, id, units, shapes);
      n += row;
      if (!hidden && units.frame !== undefined && builtOf(units, id) < 1) {
        const seconds = this.buildTimes.seconds(
          id,
          units.def[id] as number,
          this.builds,
          units.frame,
          units.built[id] as number,
        );
        if (seconds > 0) {
          // Share the build bar's row. A health bar, when present, is the only one above it.
          const belowHealth = this.bars[(n - row) * BAR_FLOATS + 7] === Bar.health;
          this.putBar(n++, i, id, units, shapes, seconds, belowHealth ? 1 : 0, Bar.buildTime);
        }
      }
      if ((this.diameter[i] as number) < REPORTED_MIN_MARKERS) continue;
      for (const bar of this.reported.barsOf(id)) {
        const value = this.reported.valueOf(bar);
        if (value > 0) this.putBar(n++, i, id, units, shapes, value, row++, Bar[bar.bar]);
      }
    }
    return n;
  }

  // From bar `n` on, those of what the engine says of unit `id` (slot i): a health bar while it is
  // damaged (below HEALTH_HIDE), under it a build bar with the percentage while it is being
  // built, under those a bar while it is paralysed; returns how many.
  private writeOwnBars(
    n: number,
    i: number,
    id: number,
    units: UnitSource,
    shapes: DefShapes,
  ): number {
    const health = units.health[id] as number;
    const built = builtOf(units, id);
    const paralysis = this.states.paralysisOf(id);
    let row = 0;
    if (health < HEALTH_HIDE) this.putBar(n + row, i, id, units, shapes, health, row++, Bar.health);
    if (built < 1) this.putBar(n + row, i, id, units, shapes, built, row++, Bar.build);
    const emp = paralysis < 1 ? Bar.emp : Bar.paralysed;
    if (paralysis > 0) this.putBar(n + row, i, id, units, shapes, paralysis, row++, emp);
    return row;
  }

  // Bar `n` over unit `id` (slot i): its value, row (0 top) and kind (Bar).
  private putBar(
    n: number,
    i: number,
    id: number,
    units: UnitSource,
    shapes: DefShapes,
    value: number,
    row: number,
    kind: number,
  ): void {
    const def = units.def[id] as number;
    const radius = shapes.radius[def] as number;
    const at = n * BAR_FLOATS;
    const p = i * PLACE;
    const top = (shapes.centreY[def] as number) + radius * BAR_ABOVE;
    const x = this.place[p] as number;
    const z = this.place[p + 2] as number;
    put(this.bars, at, x, (this.place[p + 1] as number) + top, z, value);
    put(this.bars, at + 4, radius * BAR_WIDTH, units.team[id] as number, row, kind);
  }

  /** One more bar after the units', over the point `at`, `radius` being that of what it is over. */
  addBar(at: Float32Array, radius: number, value: number, row: number, kind: number): void {
    if (!this.showBars || this.barCount * BAR_FLOATS >= this.bars.length) return;
    const to = this.barCount++ * BAR_FLOATS;
    put(this.bars, to, at[0] as number, at[1] as number, at[2] as number, value);
    put(this.bars, to + 4, radius * BAR_WIDTH, 0, row, kind);
  }

  /**
   * Picking from what the last build drew: the id of the drawn unit under pixel (x, y) of
   * `view`, -1 if none. A model is hit by the ray through the pixel meeting its collision
   * ellipsoid, as the engine's GuiTraceRay: the nearest hit wins, but a unit inside a factory
   * (one being built in it) wins over the factory. Where no model is hit, the drawn unit nearest
   * the camera whose icon's square or marker holds the pixel does, as does a unit's marker-sized
   * footprint (small and far units stay clickable).
   */
  pickAt(units: UnitSource, shapes: DefShapes, view: LodView, x: number, y: number): number {
    const width = view.viewWidth ?? 1;
    const height = view.viewHeight ?? 1;
    const aimed = this.ray.through(view.viewProjection, x, y, width, height);
    const best = this.best;
    best.id = -1;
    let near = -1;
    let nearDepth = Number.POSITIVE_INFINITY;
    for (let i = 0; i < units.count; i++) {
      if (!this.onScreen(i, units, shapes, view, this.screen)) continue;
      const id = units.ids[i] as number;
      if (aimed && this.spanAt(i, units, shapes))
        this.consider(id, shapes.factory[units.def[id] as number] === 1);
      const depth = this.screen[2] as number;
      if (depth < nearDepth && this.footprintHolds(i, x, y)) [near, nearDepth] = [id, depth];
    }
    return best.id >= 0 ? best.id : near;
  }

  // Makes the unit whose ray span is in `this.span` the best hit if the engine's rule says so
  // (CGuiTraceRay: the nearest, units inside a factory first).
  private consider(id: number, factory: boolean): void {
    const { best } = this;
    const [ingress, egress] = [this.span[0] as number, this.span[1] as number];
    const factoryBefore = best.factory ? ingress < best.ingress : egress < best.ingress;
    const insideFactory = best.factory ? ingress < best.egress : ingress < best.ingress;
    if (best.id >= 0 && !(factory ? factoryBefore : insideFactory)) return;
    Object.assign(best, { id, factory, ingress, egress });
  }

  // Whether the ray meets unit i's collision ellipsoid (into this.span); false if it does not
  // or the unit is not drawn as a model with a box.
  private spanAt(i: number, units: UnitSource, shapes: DefShapes): boolean {
    if (!drawsModel(this.kind[i] as number)) return false;
    const def = units.def[units.ids[i] as number] as number;
    if (shapes.hasBox[def] !== 1) return false;
    const [at, box] = [i * PLACE, def * BOX_FLOATS];
    return ellipsoidSpan(this.ray, this.place, at, this.place, at + 3, shapes.box, box, this.span);
  }

  // Whether the pixel is in unit i's footprint (onScreen filled this.screen): an icon's square, a
  // marker's circle, or a model's sphere where the model has no box of its own.
  private footprintHolds(i: number, x: number, y: number): boolean {
    const at = this.screen;
    const half = at[3] as number;
    if (this.kind[i] === ICON)
      return Math.abs(x - (at[0] as number)) <= half && Math.abs(y - (at[1] as number)) <= half;
    return Math.hypot(x - (at[0] as number), y - (at[1] as number)) <= half;
  }

  /**
   * The drawn units the box touches, into `out`; returns how many. A unit counts when the box
   * overlaps what is drawn of it (its icon's square, its model's sphere on screen), even only in
   * part: a box drawn across the edge of a group takes the units it cuts.
   */
  pickBox(
    units: UnitSource,
    shapes: DefShapes,
    view: LodView,
    box: readonly [number, number, number, number],
    out: Uint32Array,
  ): number {
    const [x0, y0, x1, y1] = [
      Math.min(box[0], box[2]),
      Math.min(box[1], box[3]),
      Math.max(box[0], box[2]),
      Math.max(box[1], box[3]),
    ];
    let n = 0;
    const at = this.screen;
    for (let i = 0; i < units.count && n < out.length; i++) {
      if (!this.onScreen(i, units, shapes, view, at)) continue;
      const half = this.drawnHalf(i, view);
      const [sx, sy] = [at[0] as number, at[1] as number];
      if (sx + half >= x0 && sx - half <= x1 && sy + half >= y0 && sy - half <= y1)
        out[n++] = units.ids[i] as number;
    }
    return n;
  }

  // Where drawn unit i's middle is on screen: x, y (pixels), depth (w), footprint's half size.
  private onScreen(
    i: number,
    units: UnitSource,
    shapes: DefShapes,
    view: LodView,
    out: Float32Array,
  ): boolean {
    const kind = this.kind[i] as number;
    if (kind === SKIP) return false;
    const def = units.def[units.ids[i] as number] as number;
    const p = i * PLACE;
    const m = view.viewProjection;
    const x = this.place[p] as number;
    const y = (this.place[p + 1] as number) + ((shapes.centreY[def] as number) || 0);
    const z = this.place[p + 2] as number;
    const clip = (r: number) =>
      (m[r] as number) * x +
      (m[4 + r] as number) * y +
      (m[8 + r] as number) * z +
      (m[12 + r] as number);
    const w = clip(3);
    if (w <= 1e-3) return false;
    const width = view.viewWidth ?? 1;
    const height = view.viewHeight ?? 1;
    out[0] = ((clip(0) / w + 1) / 2) * width;
    out[1] = ((1 - clip(1) / w) / 2) * height;
    out[2] = w;
    out[3] =
      kind === ICON ? (this.iconHalf[i] as number) : this.footprintHalf(i, def, kind, shapes, view);
    return true;
  }

  // Half the size, in pixels, of the footprint a click on unit i hits besides its collision
  // volume: the model's sphere on screen, but for a model with a box (hit by its ray) only what
  // keeps a small unit clickable.
  private footprintHalf(
    i: number,
    def: number,
    kind: number,
    shapes: DefShapes,
    view: LodView,
  ): number {
    const marker = markerPixelsOf(view);
    if (drawsModel(kind) && shapes.hasBox[def] === 1)
      return Math.max(PICK_PIXELS, kind === BOTH ? marker / 2 : 0);
    const modelHalf = ((this.diameter[i] as number) * marker) / 2;
    return Math.max(modelHalf, marker / 2, PICK_PIXELS);
  }

  // Half the size, in pixels, of what is drawn of unit i: its icon's square, else its model's
  // sphere on screen (at least half a marker).
  private drawnHalf(i: number, view: LodView): number {
    if (this.kind[i] === ICON) return this.iconHalf[i] as number;
    const marker = markerPixelsOf(view);
    return Math.max(((this.diameter[i] as number) * marker) / 2, marker / 2, PICK_PIXELS);
  }

  private copyPlace(i: number, team: number, out: Float32Array, at: number): void {
    const p = i * PLACE;
    for (let k = 0; k < 3; k++) out[at + k] = this.place[p + k] as number;
    out[at + 3] = team;
    for (let k = 0; k < 4; k++) out[at + 4 + k] = this.place[p + 3 + k] as number;
  }
}

// A unit's or feature's footprint for picking is at least this many pixels from its middle.
export const PICK_PIXELS = 4;

// Floats per unit in `place`: x, y, z and the orientation quaternion (and one spare).
const PLACE = 8;
// Health bars: how high above the model's centre (in radii) and how wide (in radii).
export const BAR_ABOVE = 1.1;
// BAR hides a health bar at 99% (gui_healthbars_gl4 hidethreshold); a unit has at most a health, a build and a paralysis bar of its own.
const HEALTH_HIDE = 0.99;
const BARS_PER_UNIT = 4 + MOST_REPORTED; // includes a time label beside the build bar
const BAR_WIDTH = 1.2;
// The marker size that decides health bars when markers are off (models at any size).
const MARKER_PIXELS_FOR_BARS = 6;

// A unit's build progress: 1 unless it is being built.
function builtOf(units: UnitSource, id: number): number {
  return (units.flags[id] as number) & Flags.BeingBuilt
    ? Math.min(1, units.built[id] as number)
    : 1;
}

/** Added to a cloaked unit's level in `unitLook` (a ghost's are 0 to 2, model.wgsl). */
const CLOAKED = 3;
// More paralysis than this looks the same (BAR's shader).
const MOST_PARALYSIS = 1.1;

/**
 * An instance's last float, by which the model shader draws the unit's state: under 1 its build
 * progress, from 1 on 1 + its paralysis, and for the cloaked ones CLOAKED + how far they are.
 */
export function unitLook(built: number, paralysis: number, cloak: number): number {
  if (cloak > 0) return CLOAKED + cloak;
  return built < 1 ? built : 1 + Math.min(paralysis, MOST_PARALYSIS);
}

/**
 * What the shader draws a unit under construction by: its model's draw height
 * (the engine's S3DModel::CalcDrawHeight, top - bottom; heights in the model
 * are measured from 0 as the engine's build stages measure them); UNCUT when built.
 */
export function drawHeight(shapes: DefShapes, def: number, built: number): number {
  if (built >= 1) return UNCUT;
  return Math.max(1, (shapes.top[def] as number) - (shapes.bottom[def] as number));
}

// Rows of the matrix combined into each plane: the row, and the sign of its
// addition to the last row (0: the third row alone).
const PLANE_ROW = [0, 0, 1, 1, 2, 2] as const;
const PLANE_SIGN = [1, -1, 1, -1, 0, -1] as const;

// The matrix element of row r, column k (column-major).
function element(m: Float32Array, r: number, k: number): number {
  return m[k * 4 + r] as number;
}

/** The six planes (a, b, c, d; inside where a·x + b·y + c·z + d >= 0) of clip space 0 <= z <= w. */
export function frustumPlanes(m: Float32Array, out: Float32Array): Float32Array {
  for (let p = 0; p < 6; p++) {
    const r = PLANE_ROW[p] as number;
    const sign = PLANE_SIGN[p] as number;
    for (let k = 0; k < 4; k++) {
      // left/right/bottom/top: w ± x or y; near: z; far: w - z.
      out[p * 4 + k] = sign === 0 ? element(m, 2, k) : element(m, 3, k) + sign * element(m, r, k);
    }
    const length = Math.sqrt(
      (out[p * 4] as number) ** 2 +
        (out[p * 4 + 1] as number) ** 2 +
        (out[p * 4 + 2] as number) ** 2,
    );
    for (let k = 0; k < 4; k++) out[p * 4 + k] = (out[p * 4 + k] as number) / (length || 1);
  }
  return out;
}

export function insideFrustum(
  planes: Float32Array,
  x: number,
  y: number,
  z: number,
  radius: number,
): boolean {
  for (let p = 0; p < 6; p++) {
    const d =
      (planes[p * 4] as number) * x +
      (planes[p * 4 + 1] as number) * y +
      (planes[p * 4 + 2] as number) * z +
      (planes[p * 4 + 3] as number);
    if (d < -radius) return false;
  }
  return true;
}
