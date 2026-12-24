// What the fragments of the looks' particles take besides (webgpu's cloud.wgsl Out).
#ifdef LOOKS
uniform sampler2D mapTexture;
flat out vec3 vSun;    // towards the sun: across, up and towards the eye
flat out vec3 vGround; // the ground's own colour under it

// The map's picture at p, averaged over some way around it.
vec3 groundPicture(vec3 p) {
  return textureLod(mapTexture, clamp(p.xz / mapSize(), vec2(0.0), vec2(1.0)), 2.0).rgb;
}
#endif
