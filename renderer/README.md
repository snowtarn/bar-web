The renderers and what they read, as TypeScript packages; design in [docs/renderer.md](../docs/renderer.md), the interface they read in [docs/render-interface.md](../docs/render-interface.md).

- `ts/scene/`: what both backends draw from, without GPU code: the render interface's reader, the frame builder, effects, overlays, the camera and the viewer.
- `ts/webgpu/`: the WebGPU backend.
- `ts/webgl2/`: the WebGL2 backend, for devices without WebGPU.
- `ts/shader-gen/`: makes each backend's shader module from its shader files, includes resolved (`npm run generate`; `npm run check-generated` fails when a module is not current). Its tests also validate every WGSL module and GLSL stage the backends compile (`src/validate.ts`, with the tools of `scripts/install-shader-tools.sh`).

`npm run build` in a package compiles it to `dist/` (a backend builds the scene first); the pages import each package's `dist/index.js`.
- `ts/stream/`: the recorded stream's format, decoder and player, which fill a render interface block from a recording ([docs/recorded-stream.md](../docs/recorded-stream.md)).
- `ts/assets/`: readers for BAR's asset formats (S3O, SMF, SMT, DDS).
