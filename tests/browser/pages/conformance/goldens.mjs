// Where an adapter's goldens are (tests/fixtures/conformance/goldens/<name>/):
// WebGPU's by its vendor and architecture as they are named; WebGL2's
// by the GL renderer's vendor and how it draws (Metal, llvmpipe, SwiftShader,
// else the device), leaving out the driver and compiler versions that ANGLE's
// renderer string carries, so that a system update does not move them.

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// ANGLE's "ANGLE (vendor, device, driver)" split at its top-level commas.
function angleParts(renderer) {
  const inner = /^ANGLE \((.*)\)$/.exec(renderer)?.[1];
  if (!inner) return null;
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "(") depth++;
    else if (inner[i] === ")") depth--;
    else if (inner[i] === "," && depth === 0) {
      parts.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(inner.slice(start).trim());
  return parts;
}

const KINDS = [
  [/metal/i, "metal"],
  [/llvmpipe/i, "llvmpipe"],
  [/swiftshader/i, "swiftshader"],
];

function webGl2Name(renderer) {
  const parts = angleParts(renderer);
  if (!parts) return `webgl2-${slug(renderer)}`;
  const [vendor = "", device = ""] = parts;
  const kind = KINDS.find(([pattern]) => pattern.test(renderer))?.[1] ?? slug(device);
  return `webgl2-${slug(vendor)}-${kind}`;
}

/** The goldens' folder for a viewer's adapter ("webgl2 <GL renderer>" for WebGL2). */
export function goldensFor(adapter) {
  if (adapter.startsWith("webgl2 ")) return webGl2Name(adapter.slice("webgl2 ".length));
  return slug(adapter);
}
