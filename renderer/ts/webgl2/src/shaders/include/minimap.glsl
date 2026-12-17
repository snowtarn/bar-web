// The minimap's uniforms (minimap.ts M: the rectangle, the map's size and
// pixel ratio, the camera's outline) and its helpers. Positions are in pixels
// of the canvas from its top left.
layout(std140) uniform Minimap {
  vec4 rect;
  vec4 map;
  vec4 corners[2];
} minimap;

const vec2 QUAD[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(0, 1), vec2(1, 0), vec2(1, 1));

// A point in the minimap (pixels from its top left) in the canvas's clip space.
vec4 minimapClip(vec2 p) {
  vec2 px = minimap.rect.xy + p;
  return vec4(px.x / frame.viewport.x * 2.0 - 1.0, 1.0 - px.y / frame.viewport.y * 2.0, 0.0, 1.0);
}

vec2 toMinimap(vec2 world) {
  return world / minimap.map.xy * minimap.rect.zw;
}
