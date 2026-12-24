// The ground's textures beyond the minimap (ground-data.ts groundUniforms: the same words).
layout(std140) uniform Ground {
  uvec4 flags;
  uvec4 flips;
  vec4 pages;
  vec4 splatScales;
  vec4 splatMults;
  vec4 ambient;
  vec4 diffuse;
  vec4 specular;
  uvec4 specularTex;
} ground;
