# The WebGPU backend

Draws the scene's frames (`renderer/ts/scene`) through WebGPU, behind the scene's backend interface; the WebGL2 backend (`renderer/ts/webgl2`) draws the same passes in the same order. The design and the passes are in [docs/renderer.md](../../../docs/renderer.md).

- `src/backend/`: the backend (`backend.ts`: the canvas's context, attachments, readback, the GPU timer), opening the device and the start of a page's renderer (`renderer-start.ts`: WebGPU when it can, else WebGL2), the pipelines made ahead of the first frame (`device-pipelines.ts`) and those made later (`later-pipelines.ts`), buffers that grow with the frame (`slots.ts`), bind groups, textures.
- `src/passes/`: what each pass draws, in the frame's order (`frame-passes.ts`); `pipeline.ts` and `instanced-pass.ts` are what most passes are made of, `pipelines.ts` lists every pipeline.
- `src/shaders/`: the WGSL, a `.wgsl` file per shader and the pieces they share in `include/` (`#include "..."`). `renderer/ts/shader-gen` makes them into `wgsl.generated.ts` (on `npm run build`); `wgsl.ts` starts each with the scene's constants (`SHADER_CONSTANTS`, as `SCENE_<name>`).

## Use

`npm run build` builds the scene and writes `dist/`; `npm run lint`; `npm test`. Pages import `dist/index.js` and take `renderer=auto|webgpu|webgl2`: `pages/player/viewer/` (a replay, through `scripts/browser-replay.sh --viewer`), `tests/browser/pages/synthetic/` (no engine), the conformance suite (`scripts/renderer-page.sh conformance`), the dump view (`scripts/renderer-page.sh dump-view`), the watch page.
