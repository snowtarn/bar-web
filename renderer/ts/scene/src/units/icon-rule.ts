// When a unit is drawn as its icon, and how large, as the engine does it
// with icons drawn as UI ("UnitIconsAsUI", what BAR uses): CUnitDrawerData::
// UpdateUnitIconStateScreen and CUnitDrawerGLSL::DrawUnitIconScreen.
//
// - An icon's size multiplier is its type's size (times the unit's radius / 30
//   for a radius-adjusted type other than the default), then m = 0.75 · it + 0.25.
//   The unit's radius is the engine's (CUnit::radius: its model's radius as the
//   model file gives it, the definition record's), not the drawn mesh's bounds,
//   which are larger (1.3 times for most units, 2 for a commander).
// - Its half size on screen is max(view width, view height) · 0.005 · scale / 2 · m
//   pixels (scale: the engine's UnitIconScaleUI, 1 by default).
// - The unit is drawn as its icon alone (no model) when its radius on screen is
//   under 0.9 of that half size and the camera's distance to the ground it looks
//   at, divided by m, is above FADE_START.
// - Otherwise its icon is still drawn over the model unless that distance / m is
//   under FADE_VANISH, with alpha from 64/255 at FADE_VANISH to 1 at FADE_START.
//
// BAR's settings are used, as it sets them for every player (luaintro/springconfig.lua):
// UnitIconScaleUI 1.15 and UnitIconFadeStart 3300, with UnitIconFadeVanish made
// equal to it, so an icon is never drawn faded over a model: it is there in full from
// FADE_START on (the engine's own defaults are 1, 3000 and 1000). A player's own
// changes in BAR's options (the icon scale, the icon distance) reach the rules as an IconRule
// (the page's barui/option-settings.mjs).
//
// One change from the engine: the view's long side the size is a fraction of (iconSide). BAR is
// played full screen; the page runs in a window, often smaller, and on phones. The side is taken
// as at least the screen's long side and at least MIN_SIDE CSS pixels, so an icon is as large as
// in BAR full screen on the same screen, and never smaller than in BAR full screen at 1920 px.

export const ICON_SCALE = 1.15;
export const FADE_START = 3300;
export const FADE_VANISH = 3300;
/** The three numbers a player can change (UnitIconScaleUI, UnitIconFadeStart and ...Vanish). */
export interface IconRule {
  scale: number;
  fadeStart: number;
  fadeVanish: number;
}

export const DEFAULT_ICON_RULE: IconRule = {
  scale: ICON_SCALE,
  fadeStart: FADE_START,
  fadeVanish: FADE_VANISH,
};

/**
 * A scale of 0 draws no icons: each unit is its model, whatever its size on screen, or a box of
 * its size while it has no model. A radar contact stays a marker, having nothing else to draw.
 */
export const iconsOff = (rule: IconRule = DEFAULT_ICON_RULE): boolean => rule.scale <= 0;

/** The least long side, in CSS pixels, the icon size is a fraction of (BAR full screen at 1920). */
export const MIN_SIDE = 1920;

const RADIUS_SCALE = 30; // icon::IconData::GetRadiusScale()
const BASE = 0.005; // CUnitDrawerData::iconSizeMult
const MIN_ALPHA = 64 / 255;

export interface IconShape {
  size: number;
  radiusAdjust: boolean;
  isDefault: boolean;
  /** The unit's radius as the engine has it (its definition record's). */
  radius: number;
}

/** The icon's size multiplier m. */
export function iconMultiplier(shape: IconShape): number {
  const adjust = shape.radiusAdjust && !shape.isDefault ? shape.radius / RADIUS_SCALE : 1;
  return shape.size * adjust * 0.75 + 0.25;
}

/**
 * The long side, in the view's pixels, an icon's size is a fraction of: the view's (width x
 * height pixels), the screen's (`screenSide` CSS pixels, 0: not known) or MIN_SIDE CSS pixels,
 * whichever is largest (`pixelRatio`: the view's pixels per CSS pixel).
 */
export function iconSide(width: number, height: number, pixelRatio: number, screenSide: number) {
  return Math.max(width, height, Math.max(screenSide, MIN_SIDE) * pixelRatio);
}

/** The icon's half size in pixels for multiplier m, `side` being the long side (iconSide). */
export function iconHalfPixels(
  side: number,
  multiplier: number,
  rule: IconRule = DEFAULT_ICON_RULE,
): number {
  const base = Math.max(1, side * BASE * rule.scale);
  return (base / 2) * multiplier;
}

/** Whether the unit is drawn as its icon alone (its radius on screen in pixels). */
export function drawnAsIcon(
  radiusPixels: number,
  halfPixels: number,
  groundDistance: number,
  multiplier: number,
  rule: IconRule = DEFAULT_ICON_RULE,
): boolean {
  return groundDistance / multiplier > rule.fadeStart && radiusPixels < halfPixels * 0.9;
}

/** The alpha of the icon drawn over a unit that is not an icon (0: none). */
export function overlayAlpha(
  groundDistance: number,
  multiplier: number,
  rule: IconRule = DEFAULT_ICON_RULE,
): number {
  const d = groundDistance / multiplier;
  if (d < rule.fadeVanish) return 0;
  if (d >= rule.fadeStart) return 1; // with the two equal: at once
  return MIN_ALPHA + (1 - MIN_ALPHA) * ((d - rule.fadeVanish) / (rule.fadeStart - rule.fadeVanish));
}
