# The scene: what both backends draw from

Draws a game from the render interface block, written by the engine or by the stream player, up to the point where a GPU is needed. Three layers:

```
render interface block ──> InterfaceReader ──> FrameBuilder ──> Frame (plain data) ──> Backend ──> canvas
   (engine or player)        (source)        (what to draw)                         (renderer/ts/webgpu or webgl2)
```

No module here names a WebGPU type or global (`src/webgpu-free.test.ts`), so both backends share it unchanged and everything is tested without a GPU. The design, the passes, the quality presets and the instance layout are in [docs/renderer.md](../../../docs/renderer.md).

## Layout

- `src/reader/`: the interface reader, the offsets (`layout.ts`, from the generated `render-interface.generated.ts`), records and tables, dumps (`block-copy.ts`), the projectile motion rule.
- `src/frame/`: the frame builder, the `Frame` a backend draws, the frame uniforms, the backend interface (`backend.ts`), growth of the per-slot arrays, the playback clock.
- `src/units/`, `src/models/`: unit and feature instances, poses, icons, nano streams; models and piece transforms.
- `src/effects/`: shots, explosions, launch clouds, smoke trails, particles.
- `src/overlays/`: the minimap, order lines, selection rings, shadow shapes and ghosts (buildings being placed, drawn as translucent models).
- `src/terrain/`, `src/fog/`: the ground's data and textures, water, the line-of-sight fog.
- `src/camera/`, `src/math/`: the orbit and touch cameras, matrices.
- `src/viewer/`: the viewer (reader, builder and backend tied to a canvas, the asset loading and the loop), quality, render scale, device profile, the renderer's choice.
- `src/diagnostics/`: pixel census, frame statistics, read profile.
- `src/testing/`: test helpers (the conformance dump, the fixture block, an allocation meter, the engine's piece dumps, the benchmarks).

`src/index.ts` is the package's entry point: what the backends and the pages use.

## Use

`npm run build` writes `dist/` (with declarations, which the backends type-check against); `npm run lint`; `npm test` (among them the reader against the engine side's fixture block, the frame builder on the conformance dump and its allocation budget). Benchmarks: `node src/testing/feature-batches.bench.ts`, `node src/testing/minimap.bench.ts`.
