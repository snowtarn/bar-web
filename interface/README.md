# interface

The render interface's single definition, and the generator of every file made from it. The interface is the block of memory the engine side publishes for renderers; the recorder records it, and the stream format carries it.

## Where things are described

- [docs/render-interface.md](../docs/render-interface.md): the guide (ideas, rules, versioning, and the steps of a new version).
- [docs/snapshot.md](../docs/snapshot.md): the reference, every record byte by byte and where the regions lie (its tables are generated from here).
- [docs/recorded-stream.md](../docs/recorded-stream.md): the recorder's raw file, and what plays a recording. How one is stored is in [docs/recorded-stream-7.md](../docs/recorded-stream-7.md).

## Layout

- `src/definition/`: the definition, TypeScript data. One file per topic, listed in `index.ts`, each in sections (a section is a heading in the generated code); `block.ts` holds the block's dimensions and its regions in the order they lie; `version.ts` the two versions (the block's layout version, recorded, and the live version of the locator and the command ring beside the block).
- `src/schema.ts`: the vocabulary (records, fields, constants, flags, enumerations, sections, dimensions, regions) and the helpers the definition is written with.
- `src/layout.ts`: lays records out by C rules (no implicit padding, every byte spelled out).
- `src/validate.ts`: names unique in each language, flag sets, regions made of what exists.
- `src/emit-*.ts`: one emitter per output; `src/generate.ts` writes them all, or checks them.

## Generated files

Committed, so that builds need no generator step:

- `engine/render-interface/generated/RenderInterfaceLayout.h`: the C++ structs, with every size and offset `static_assert`ed.
- `engine/render-interface/generated/RenderInterfaceRegions.h`: `Dimensions`, where each region lies (`PlaceRegions`) and the header's offsets.
- `engine/recorder/generated/RecorderRegions.h`: the tables and the regions a recording copies once or by their sequence.
- `renderer/ts/scene/src/reader/render-interface.generated.ts`: the TypeScript offsets, constants, flags and enumerations.
- `docs/snapshot.md`: the tables between `generated` markers.

## Commands

```sh
npm --prefix interface run generate          # write every generated file
npm --prefix interface run check-generated   # fail if one is not current (scripts/check.sh runs it)
npm --prefix interface test
npm --prefix interface run lint
```

## A new version

Any change of the block's layout or meaning is a new layout version (a change of the locator or the command ring, which lie outside the block, raises `LIVE_VERSION` instead and records nothing again):

1. Change the definition where its topic is: a new field usually takes a `reserved(n)` (the field, then `reserved(n - 1)`); a new record goes in its topic's section; a new region is one entry in `block.ts`.
2. Raise `LAYOUT_VERSION` in `src/definition/version.ts`.
3. Generate, test and lint as above.
4. Follow the rest of the steps in [docs/render-interface.md](../docs/render-interface.md#a-new-version): the exporter, the fixture, the stream, the reader, and recording again.
