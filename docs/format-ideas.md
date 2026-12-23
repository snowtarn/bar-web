# Format ideas

A design note: ideas for later stored formats ([recorded-stream-7.md](recorded-stream-7.md)), not plans. None of them is built; each says what the format does and what the idea would change.

## A decoder in wasm

A page unpacks columns and puts the frames together in JavaScript, in a worker. With a fast decoder in WebAssembly the worker would copy a chunk's file into the module's memory, and the module would decode it there, writing the block's records into memory it already holds. Encodings that cost more to undo would then be affordable.
