# Asset readers (TypeScript)

Bytes in, GPU-ready arrays out, for BAR's asset formats: S3O models, SMF maps with SMT tile
files, and DDS textures. No dependencies, no Node or browser APIs in the library
(`src/*.ts`), so it runs in Node, a browser and a worker. Game data is untrusted: every
offset and length is bounds checked, and anything truncated or inconsistent throws
`AssetError` (and nothing else; the tests truncate and corrupt files to make sure).

```ts
import {
  readS3o,
  readSmf,
  readSmt,
  smtTileLevels,
  locateTile,
  readDds,
  worldHeight,
} from "./src/index.ts";
```

## S3O: `readS3o(bytes): S3oModel`

- `pieces`: depth first, root first. Each has `name`, `parent` (index or -1), `children`
  (indices), `offset` (from the parent), `primitiveType` as stored, and ranges into the
  shared buffers: `firstVertex`/`vertexCount`, `firstIndex`/`indexCount`.
- `vertices`: one `Float32Array` for all pieces, 8 floats per vertex (`S3O_VERTEX_STRIDE`):
  position xyz, normal xyz, texture coordinates uv. Piece-local space; apply the piece
  offsets and animation yourself. Normals that are not finite are zeroed (as the engine does).
- `indices`: one `Uint32Array` triangle list for all pieces; the values already include
  the piece's `firstVertex`, so one vertex buffer and one index buffer draw any piece
  with `drawIndexed(indexCount, 1, firstIndex)`. Quads are split into two triangles and
  strips unrolled (restart marker 0xffffffff honoured, no winding flip, as the engine
  does; BAR's models contain no strips).
- `textures`: the two texture names as stored (`"arm_color.dds"`, or empty). The engine
  loads the name as given, then under `unittextures/`.
- `radius`, `height`, `mid`: from the header.
- Limits: 4M vertices and 16M indices per model (pieces may share data, so file size alone
  does not bound the output).

## SMF and SMT: `readSmf(bytes): SmfMap`, `readSmt(bytes): SmtFile`

- `width`, `height` (map squares, multiples of 128), `squareSize`, `minHeight`, `maxHeight`.
- `heightmap`: `Uint16Array`, `(width+1)*(height+1)`, row by row. `worldHeight(range, raw)`
  converts as the engine does, `min + raw * ((max - min) / 65536)` in 32 bit floats. The
  engine uses the `smf.minheight`/`smf.maxheight` of the map's `mapinfo.lua` instead of
  the header's when the file sets them (Supreme Isthmus does: header -50..100, mapinfo
  -148..655), so pass that range if you have it; the reader does not run Lua.
- `metalMap`, `typeMap`: `width/2 * height/2` bytes each. `vegetation`: grass map or null.
- `minimap`: nine `TextureLevel`s, BC1, 1024x1024 down to 4x4.
- `tileFiles` (name as stored; the engine looks under `maps/`, and `mapinfo.lua` can
  override the names), `numTiles`, `tileIndex` (`Uint32Array`, `width/4 * height/4`, row
  by row, each entry checked against `numTiles`). `locateTile(map, n)` gives the file and
  the tile within it.
- `readSmt` checks the header and returns `tiles`, a view of the tile data;
  `smtTileLevels(smt, tile)` gives four BC1 `TextureLevel`s (32, 16, 8, 4 texels, 680
  bytes in all) to copy into a tile atlas.
- `featureTypes`, `features`: the map's pre-placed features.

## DDS: `readDds(bytes): DdsTexture`

`format` (WebGPU names: `bc1-rgba-unorm`, `bc2-...`, `bc3-...`, also bc4, bc5, bc7 from
DX10 headers, `rgba8unorm`, `bgra8unorm`; `rgb8` and `bgr8` for 24 bit files, which have
no GPU format and need expanding), `width`, `height`, `mipLevelCount`, `faceCount` (6 for
cube maps), and `levels`.

## TGA: `readTga(bytes): RgbaImage`

True colour (24 or 32 bit) or grey, raw or run-length encoded, any origin; RGBA8 with the
top row first. Colour-mapped and 16-bit files are refused (BAR has none).

## Decoding and upload

- `decodeBc1`, `decodeBc2`, `decodeBc3` (and `bcDecoder(format)`): one level to RGBA8, for
  GPUs without `texture-compression-bc`.
- `mipChain`, `halve`, `flipRows`: RGBA8 mips by a 2x2 box filter, and a vertical flip.
- `ddsForUpload(dds, {bc, maxDecodedSize})`: a DDS as the GPU takes it, block-compressed as
  stored when the device has BC and the size is whole blocks, else decoded (levels above
  `maxDecodedSize` dropped). `imageForUpload(image)`: a TGA or PNG image flipped to the
  DDS files' row order (the engine flips DDS files but not other images on load), with mips.

## `TextureLevel`

`{ face, mip, width, height, offset, byteLength, bytesPerRow, rowsPerImage, data }`.
`data` is a view into the input bytes (no copy), laid out for
`queue.writeTexture({ texture, mipLevel, origin: { z: face } }, data, { bytesPerRow, rowsPerImage }, ...)`.
`FORMAT_INFO[format]` says whether a format needs `texture-compression-bc` or expanding.
Mind that the engine flips DDS images vertically on load; flip V when sampling them.

## Tools

```sh
npm ci && npm run lint && npm test              # in this directory
scripts/extract-map.sh <map.sd7> <dir>          # from the repo root: unpack a map archive
```
