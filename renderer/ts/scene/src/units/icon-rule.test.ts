import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_ICON_RULE,
  drawnAsIcon,
  FADE_START,
  FADE_VANISH,
  iconHalfPixels,
  iconMultiplier,
  iconSide,
  iconsOff,
  overlayAlpha,
} from "./icon-rule.ts";

const ship = { size: 2, radiusAdjust: false, isDefault: false, radius: 60 };

test("the multiplier is 0.75 of the type's size plus 0.25", () => {
  assert.equal(iconMultiplier(ship), 1.75);
});

test("a radius-adjusted type scales with the unit's radius over 30, the default does not", () => {
  assert.equal(iconMultiplier({ ...ship, radiusAdjust: true }), 3.25);
  assert.equal(iconMultiplier({ ...ship, radiusAdjust: true, isDefault: true }), 1.75);
});

test("the half size is half of 1/200 of the long side, times BAR's 1.15 and the multiplier", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(iconHalfPixels(2400, 1), 6.9);
  near(iconHalfPixels(2400, 2), 13.8);
});

test("the long side is the view's when it is the largest", () => {
  assert.equal(iconSide(2400, 1200, 1, 1920), 2400);
  assert.equal(iconSide(1200, 2560, 1, 1920), 2560);
});

test("a window smaller than the screen takes the screen's side", () => {
  assert.equal(iconSide(1280, 720, 1, 2560), 2560);
  assert.equal(iconSide(2560, 1440, 2, 2560), 5120, "in the view's pixels");
});

test("a small screen, or none known, takes 1920 CSS pixels", () => {
  assert.equal(iconSide(844, 390, 1, 844), 1920);
  assert.equal(iconSide(1688, 780, 2, 844), 3840);
  assert.equal(iconSide(800, 600, 1, 0), 1920);
});

test("a unit is an icon when far and smaller on screen than 0.9 of its icon", () => {
  assert.equal(drawnAsIcon(5, 6, FADE_START * 2, 1), true);
  assert.equal(drawnAsIcon(5.5, 6, FADE_START * 2, 1), false); // larger than 0.9 of the icon
  assert.equal(drawnAsIcon(1, 6, FADE_START * 0.9, 1), false); // too near
});

test("BAR's icon over a model appears at once, in full, at FADE_START", () => {
  assert.equal(FADE_VANISH, FADE_START);
  assert.equal(overlayAlpha(FADE_START * 0.99, 1), 0);
  assert.equal(overlayAlpha(FADE_START, 1), 1);
  assert.equal(overlayAlpha(FADE_START * 2, 2), 1);
  assert.equal(overlayAlpha(FADE_START * 1.9, 2), 0);
});

test("the icon scale grows the icon, the fade distances move where icons begin", () => {
  const big = { ...DEFAULT_ICON_RULE, scale: 2 * DEFAULT_ICON_RULE.scale };
  assert.equal(iconHalfPixels(2400, 1, big), 2 * iconHalfPixels(2400, 1));
  const near = { ...DEFAULT_ICON_RULE, fadeStart: 1000, fadeVanish: 1000 };
  assert.equal(drawnAsIcon(5, 6, 1500, 1), false);
  assert.equal(drawnAsIcon(5, 6, 1500, 1, near), true);
  assert.equal(overlayAlpha(1500, 1, near), 1);
});

test("only a scale of 0 turns the icons off", () => {
  assert.equal(iconsOff(), false);
  assert.equal(iconsOff({ ...DEFAULT_ICON_RULE, scale: 0.85 }), false);
  assert.equal(iconsOff({ ...DEFAULT_ICON_RULE, scale: 0 }), true);
});
