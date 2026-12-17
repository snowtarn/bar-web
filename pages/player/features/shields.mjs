// Plasma shields in the skirmish (shields-model.mjs): a sphere round each unit with a rim, and the
// circle where it meets the ground, as BAR's shield gadget draws. LuaUI gives the shields'
// charge four times a second; their places are the renderer's each frame. The sphere is a 2D
// layer's circle, not a mesh.

import { cssColour } from "../ui/colour.mjs";
import { feature } from "./manifest.mjs";
import { createScreenLayer } from "./screen-layer.mjs";
import { flashOf, groundRadius, noteHits, screenRadius, shieldColour } from "./shields-model.mjs";

const POLL_MS = 250;
const FILL_ALPHA = 0.16; // the sphere's tint at its rim, added to by a hit
const RIM_ALPHA = 0.45;
const GROUND_ALPHA = 0.6;
const GROUND_PIXELS = 1.5;

function drawShield(context, project, { centre, radius, colour, flash }) {
  const at = project(centre);
  const reach = screenRadius(project, centre, radius);
  if (!at || reach === null) return;
  const fill = context.createRadialGradient(at[0], at[1], reach * 0.6, at[0], at[1], reach);
  fill.addColorStop(0, cssColour(colour, 0));
  fill.addColorStop(1, cssColour(colour, FILL_ALPHA + 0.35 * flash));
  context.beginPath();
  context.arc(at[0], at[1], reach, 0, 2 * Math.PI);
  Object.assign(context, {
    fillStyle: fill,
    strokeStyle: cssColour(colour, RIM_ALPHA + 0.5 * flash),
    lineWidth: 1.5,
  });
  context.fill();
  context.stroke();
}

function create({ viewer, canvas, rings, gameData }) {
  const layer = createScreenLayer(viewer, canvas, "shields");
  let shields = []; // the last answer's, those that are on
  let seen = new Map();
  let drawing = false;
  let stopped = false;
  let frame = 0;
  const placed = (shield) => {
    const at = viewer.units.position(shield.id);
    return at ? { ...shield, at } : null;
  };
  const groundRings = () =>
    shields.map((shield) => ({
      unit: shield.id,
      x: 0,
      z: 0,
      radius: groundRadius(shield.radius, shield.height),
      width: GROUND_PIXELS,
      colour: [...shieldColour(shield.charge), GROUND_ALPHA],
    }));
  const poll = async () => {
    const answer = await gameData.query("shields").catch(() => null);
    if (stopped || !answer) return;
    const now = performance.now();
    seen = noteHits(seen, answer.shields, now);
    shields = answer.shields.filter((s) => s.on && s.charge > 0);
    rings.set("shields", groundRings());
  };
  const draw = () => {
    frame = requestAnimationFrame(draw);
    const now = performance.now();
    const here = shields.map(placed).filter(Boolean);
    if (here.length === 0) {
      if (drawing) layer.clear();
      drawing = false;
      return;
    }
    drawing = true;
    layer.draw((context, project) => {
      for (const { at, radius, height, charge, id } of here) {
        const flash = flashOf(seen.get(id)?.hitAt ?? Number.NEGATIVE_INFINITY, now);
        const centre = [at[0], at[1] + height, at[2]];
        drawShield(context, project, { centre, radius, colour: shieldColour(charge), flash });
      }
    });
  };
  const timer = setInterval(poll, POLL_MS);
  frame = requestAnimationFrame(draw);
  return {
    report: () => ({ shields: shields.map((s) => [s.id, s.charge]), draw: layer.cost() }),
    stop() {
      stopped = true;
      clearInterval(timer);
      cancelAnimationFrame(frame);
      layer.remove();
      rings.clear("shields");
    },
  };
}

export const shields = feature({
  id: "shields",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
