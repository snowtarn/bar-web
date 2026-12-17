# Format ideas

A design note: ideas for a later stored format ([recorded-stream.md](recorded-stream.md)), not plans. None of them is built; each says what the format does and what the idea would change.

## Variable-width integers

The chunk's columns are 32-bit words split into four byte planes, and many fields are `u8`, `u16` or `u32` by their range rather than by their values. Residuals and differences are already zigzagged (`region-coder.ts`), and counts are varints. Writing every column as zigzag varints would store small residuals in one byte without relying on the compressor to find the zero planes. It needs measuring: the byte planes compress well under Brotli, and varints give up the fixed width the planes rely on.

## A more columnar layout

The chunk is already columnar (`chunk-columns.ts`): one column per field for units and pieces, one per record word for projectiles, events and features, and the tracks are stored the same way. What is stored record by record is the regions' changed words, which share one column (`region.values`) whatever their field, and the header file, which holds the block's static parts as byte patches. A column per region field (every team state's metal, then every team state's energy) would give the compressor longer runs of similar values. The cost is in decoding: a record is put together from more columns, which is more work per frame on a phone.

## A decoder in wasm

A fast decoder in WebAssembly would fit both ideas above: the page copies the compressed chunk into the module's memory, and the module decompresses and decodes it there, writing the block's records into memory it already holds. Heavier encodings (varints, more columns) cost less there than in JavaScript.

## Longer chunks, decoded while they arrive

A chunk is 8 s (240 frames), one request each. Its segments (1 s each) are length-prefixed and the coders' state carries over from one segment to the next, so a decoder can start on a segment as soon as its bytes are in, before the rest of the chunk has arrived: the browser decodes the `Content-Encoding` as the body streams, and the body can be read as a stream. With that, chunks of 16 s halve the requests without delaying the first picture. A seek decodes from the chunk's start to the frame asked for, so the worst seek takes up to twice as long, and the full state at a chunk's start is written half as often.

## Older recordings on newer renderers

A recording plays only on a player of its own format version and render interface version; a new version means encoding or recording again ([recorded-stream.md](recorded-stream.md), "Versions"). To keep older recordings playable, a player could keep a decoder per stored format, and translate an older interface's block into the current one (one step per interface version, each adding defaults for what the older version lacks). The cost is code kept for every past version, and tests for each step.
