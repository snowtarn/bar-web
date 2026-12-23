// The WebGL2 backend: the scene's frames (renderer/ts/scene) drawn through WebGL2,
// behind the scene's backend interface (the renderer's choice between the two is
// the scene's renderer-choice.ts).
export { GlBackend, type GlOptions } from "./backend/backend.ts";
export { GlPrograms } from "./backend/gl-programs.ts";
export { type UploadMode, uploads } from "./backend/instances.ts";
export { type GlCaps, glCaps, uploadTexture } from "./backend/textures.ts";
export { GroundGl } from "./passes/ground.ts";
export { PASSES, type PassName, passSet } from "./passes/pass-list.ts";
