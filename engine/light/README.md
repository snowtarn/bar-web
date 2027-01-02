# engine/light

The light engine: the third engine a site serves, for every game but a player's on BAR's lobby (engine replays, skirmishes, rooms by link and battles watched on the lobby). Who plays on BAR's lobby runs the version's own engine. One patch per engine version, `<tag>/recoil.patch`, on top of that version's own series in `../versions/<tag>/`, which stays as it is. It has BARb linked, so one package plays every game.

It must stay in sync with the version's own engine and with upstream's: replays recorded elsewhere play on it, and a room's players may run either.

- **Build:** `scripts/build-site-engine.sh --light`; its key is `scripts/engine-key.sh --light`, and `ENGINE_EDITION=light` makes the other engine scripts take the patch too. `scripts/engine-versions.sh --light` lists the versions that have one. A replay of a version without one runs that version's own engine.
- **Recorder:** `scripts/release-light-recorder.sh` builds it for Node with the recorder (no AIs), for recording on a machine with little memory. The recorder takes what the render interface publishes, which the light engine keeps whole. `scripts/light-recorder.patch` comes on top: a fix for L27, where worker threads could grow a map at the same time.
- **Change:** in an engine clone, commit the version's series, then the light changes on a branch on top; `scripts/engine-patches.sh export-light <clone> <commit with the series> <branch>` writes the patch.

## What it changes

The rows without "always" are behind `HEADLESS`: a full engine compiles upstream's lines. The rows under `rts/Sim/` change where data is kept, not what is computed.

| # | Where | Edit | Reason |
| --- | --- | --- | --- |
| L1 | `rts/Map/SMF/SMFGroundDrawer.cpp`, new `NullMeshDrawer.h` | a mesh drawer that draws and owns nothing, whatever the setting `ROAM` says | the terrain mesh's node pools: about 100 MB on wasm32, 200 on wasm64. The setting cannot do it: the game's `luaintro/springconfig.lua` sets it back during the load |
| L2 | `rts/Rendering/GL/VBO.cpp` | a buffer gets memory only when it is mapped | headless buffers are plain memory that nothing reads |
| L3 | `rts/Rendering/Models/3DModelVAO.*`, `IModelParser.cpp` | the shared vertex and index buffers are counted, not filled; no shatter pieces | the largest block: more copies of every unit model |
| L4 | `rts/Rendering/Models/3DModelPiece.*`, `IModelParser.cpp` | a piece keeps its first 2 vertices and 3 indices once its model is loaded | the simulation reads vertices 0 and 1 and whether there are 3 indices |
| L5 | `rts/Rendering/Models/`: the four parsers | always: the piece pools grow, in a deque, instead of starting at the maximum | 61,440 slots per format, about a tenth used. Same pieces, same order, stable addresses |
| L6 | `rts/Rendering/GL/RenderBuffers.h` | no reserves for draw buffers | about 187 MB |
| L7 | `rts/Sim/Path/QTPFS/NodeLayer.*` | always: unused node ids are a counter and a stack, not a list of all; chunks of 1,024 nodes | 44 lists of 524,288 ids. The ids come out in the same order |
| L8 | `rts/Sim/Path/QTPFS/PathThreads.h` | always: the search tables have the size of the nodes in use | 4 MB per thread. They grow at the start of a search, before an id above their size can be asked for |
| L9 | `rts/Sim/Misc/LosMap.cpp` | always: the ray tables grow to the largest radius used | 32,769 vector headers for each of 32 threads |
| L10 | `rts/Game/Game.cpp` | always: the definitions parser is freed after its last use | it lived on beside the models and LuaRules |
| L11 | `rts/Map/SMF/SMFGroundTextures.cpp` | the ground texture tiles are not read | the page reads the map file itself |
| L12 | `rts/Rendering/Textures/TextureAtlas.cpp` | the atlases keep names, sizes and layout, not pixels | nothing uploads them |
| L13 | new `rts/Game/MemoryLog.*`, called in `Game.cpp` and `LoadScreen.cpp` | the setting `LogMemory` (below) | off by default |
| L14 | `rts/build/cmake/Wasm/RecoilWasm.cmake` | the memory grows in steps of 16 MB | Emscripten's default takes a fifth more than was asked for, up to 96 MB |
| L15 | the same file | the page may pass a `wasmMemory` of its own | a phone's page gives the 64-bit build a 4 GB maximum in place of the declared 16 (`pages/player/replay/engine-memory.mjs`) |
| L16 | `rts/Lua/LuaHandleSynced.cpp` | Lua's C functions get no names for saved games | about 5 MB in all, and 25 ms for each of the two Lua states; a headless engine saves no games |
| L17 | new `rts/System/Platform/Wasm/CleanMemory.*`, `RecoilWasm.cmake` | in a load for a snapshot, memory is cleared as it is freed | a snapshot would carry what loading left behind, textures' pixels among it |
| L18 | new `rts/System/Platform/Wasm/SnapshotContents.*`, `LeftOut.h`, and small functions in `Map/`, `Sim/Path/QTPFS/`, `System/FileSystem/` | a snapshot leaves out what the engine makes again in less time than its download takes: Lua's garbage, the map's heights (not the render interface's copy of them) and all that follows from them, the crossing points of the path nodes, the names of the pool's files | each is made again at once when the snapshot is taken and compared. What comes out otherwise is kept as a copy |
| L19 | `rts/System/FileSystem/Archives/GzipFile.*`, `PoolArchive.cpp` | in the browser: a pool file is read with one call, one above 256 KB in pieces | zlib makes nine, each of them a call to another thread |
| L20 | `rts/System/FileSystem/Archives/ZipFileWindow.*`, `ZipArchive.cpp` | in the browser: zip archives are read through a window of 64 KB | the same |
| L21 | `rts/System/FileSystem/KnownFolders.*`, `FileSystem.cpp`, `DataDirsAccess.cpp` | in the browser: no file is looked for in a folder that does not exist | most of the load's lookups miss |
| L22 | `PoolArchive.cpp`, `IArchive.*`, `VFSHandler.*`, `ArchiveScanner.cpp` | a pool file is hashed when its hash is asked for, and nothing is reserved for the hashes | only few are asked for |
| L23 | `rts/Rendering/Textures/`: `S3OTextureHandler.cpp`, `TextureAtlas.cpp`, `NamedTextures.cpp`, new `ImageSize.h` | the models' and the atlases' textures are not opened. Of a named texture the first bytes are read, for its size | nothing draws them. Atlas entries are 1 x 1 |
| L24 | `rts/Map/SMF/SMFReadMap.cpp` | the ground's extra textures, the splat normals among them, are not read | the page reads the map file itself |
| L25 | `rts/Map/ReadMap.cpp`, `SMFReadMap.cpp` | one set of ground normals | only unsynced Lua can tell, on ground that changed out of sight |
| L26 | `rts/System/FileSystem/Archives/SevenZipArchive.*` | files are hashed in place, and an unpacked block is freed once its files are read | a whole map was in memory twice at the load's peak |
| L27 | `rts/Rendering/Common/ModelDrawerData.h`, `rts/System/LoadSave/DemoRecorder.cpp`, `rts/System/Sync/SyncChecker.h` | no reserves for the drawers and the demo, a sync history of 1 MB in place of 10 | about 31 MB on wasm32 |
| L28 | `rts/System/creg/SerializeLuaState.cpp` | one name is kept for each Lua C function | a function is reachable under many |
| L29 | `rts/lib/lua/src/ltablib.cpp` | `table.concat` makes one string | the strings between were garbage, about 80 MB at the peak |
| L30 | `rts/Lua/`: the garbage collector's control | Lua's garbage is collected once a state has grown by half | it was skipped at random, by the share of a limit of gigabytes, which left many times the live data |
| L31 | `rts/Sim/`: the pools of units, features, weapons and projectiles, `rts/Map/`: the map damage's | the pools grow in smaller chunks, and as they are needed | the first chunk was far larger than a duel needs. Same order of ids |
| L32 | `rts/Sim/Misc/GroundBlockingObjectMap.*` | cells only where objects have stood | most of a map stays empty |
| L33 | new `rts/System/Platform/Wasm/IdleThreads.js`, `RecoilWasm.cmake` | in the browser: `endIdleThreads` ends the workers of threads that have ended, and the page calls it at the first frame | Emscripten keeps them for the next threads: 14 of 24 after a load, about 60 MB. A thread started later gets a new worker, in about 50 ms |

## Memory log

`LogMemory = 1` logs a line per loading step, `[Memory] linear=.. allocator=.. lua=.. MB at "<step>"`: the state when the step starts, and at the end of the load the bytes of each Lua state. `LogMemory = 2` adds `used`, the 4 KB pages that are not all zero; it reads the whole memory at each step, so it is slow.
