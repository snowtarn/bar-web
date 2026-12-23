# The WebGL2 backend

Draws the scene's frames (`renderer/ts/scene`) through WebGL2, for devices without WebGPU, behind the scene's backend interface; the passes and their order are the WebGPU backend's (`renderer/ts/webgpu`). Where the two differ is in [docs/renderer.md](../../../docs/renderer.md).

- `src/backend/`: the backend (`backend.ts`), programs (`gl-programs.ts` makes them ahead), fixed-function state, instance buffers, data textures, render targets, the GPU timer.
- `src/passes/`: what each pass draws; `pass-list.ts` names them in drawing order, `programs.ts` lists the programs they need, `instanced-pass.ts` is what most passes are made of.
- `src/shaders/`: the GLSL ES 3.00, ported by hand from the WGSL: a `.vert` and a `.frag` file per program and the pieces they share in `include/` (`#include "..."`). `renderer/ts/shader-gen` makes them into `glsl.generated.ts` (on `npm run build`); `glsl.ts` starts each with its version and the scene's constants (`SHADER_CONSTANTS`, as `#define SCENE_<name>`).
- `src/testing/`: a fake WebGL2 context for the unit tests.

`npm run build` builds the scene and writes `dist/`; `npm run lint`; `npm test` (the shader tests compare blocks with the WebGPU package's built WGSL, so build it first). Pages load `dist/index.js` when WebGL2 is chosen (`renderer=webgl2`, or no WebGPU); `scripts/renderer-page.sh webgl2` draws the same dump on both backends.
