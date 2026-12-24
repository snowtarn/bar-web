// The ground's textures (passes/ground.ts): what is missing is off in flags.
struct Ground {
  flags: vec4u,       // tiles, splat detail normals (with their distribution), blend normals, splat alpha is detail
  flips: vec4u,       // distribution, blend normals: their first row is the map's far edge
  pages: vec4f,       // tile pages across x and z, texels (elmos) a side, mip levels
  splatScales: vec4f, // repeats per elmo
  splatMults: vec4f,
  ambient: vec4f,     // groundAmbientColor
  diffuse: vec4f,     // groundDiffuseColor
  specular: vec4f,    // groundSpecularColor
  specularTex: vec4u, // the specular texture: loaded, its first row is the map's far edge
}
