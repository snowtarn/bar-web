# Documentation

Start with the architecture; each other document stands on its own.

| Document | What it covers |
| --- | --- |
| [architecture.md](architecture.md) | The whole picture: the engine flow and the recorded flow, the layers and their packages, where each kind of data comes from |
| [engine-port.md](engine-port.md) | Recoil's headless simulation built for wasm64: toolchain, allocator, threads, exceptions, the principles of the seams, determinism and sync, memory, the engine in a page |
| [seams.md](seams.md) | Every edit to an engine file, one by one |
| [building.md](building.md) | Building the engine and running the checks |
| [engine-versions.md](engine-versions.md) | Supporting a new engine release: what to run, how long it takes, what usually breaks |
| [render-interface.md](render-interface.md) | A guide to the contract between the engine side and the renderers: sequence counters, tables, events, requests, the time base, versioning, adding a field |
| [snapshot.md](snapshot.md) | The render interface's reference: every record's layout (tables generated from `interface/src/definition/`) |
| [renderer.md](renderer.md) | The reader, the frame builder, the two backends, the passes, quality and the device profile, render scale, picking, assets, the allocation budget, conformance |
| [recorded-stream.md](recorded-stream.md) | The recorded flow: the raw recording, the map's heights, the decoder and player, the playback buffer, sound, sizes, versions |
| [recorded-stream-7.md](recorded-stream-7.md) | How a recording is stored: its files, the named columns and what each means |
| [format-ideas.md](format-ideas.md) | A design note: ideas for a later stored format (a decoder in wasm) |
| [pipeline.md](pipeline.md) | Publishing a replay: the steps, the published layout, the index, asset sets, phone textures, what to redo when something changes |
| [releases.md](releases.md) | What the hosting gets as built files: the replay tool's bundle and the native recorder, their signed manifest, where releases are made and kept |
| [site.md](site.md) | How the site and the published data are served: addresses, cache lifetimes, encodings, the content security policy and other headers, indexing |
| [embedding.md](embedding.md) | The player or a skirmish in a frame of another website: how to embed it, the messages, what the page can switch off and add |
| [replay-events.md](replay-events.md) | What happened in a replay, as the Events panel lists it: the file's format, where the page asks for it, how one is made |
| [interface-guide.md](interface-guide.md) | The viewer's interface: components, layouts, the toggle rule, settings, debug mode, feedback, the landing page, how interface work is checked |
| [telemetry.md](telemetry.md) | What the pages send as usage statistics, where it goes and how to read it |
| [testing.md](testing.md) | `scripts/check.sh`, unit tests, browser tests, the site and listen checks, sync checks, locks |
