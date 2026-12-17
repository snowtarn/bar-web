# engine/barb

BARb, BAR's skirmish AI (`AI/Skirmish/BARb` in the engine, a submodule), patched to run in the wasm engine: one series per engine version, in `<tag>/`. Plain diffs against the BARb commit that the version's tag pins (`../versions/<tag>/upstream.txt`), applied by `scripts/engine-patches.sh apply` after the engine's own series, in this order:

1. `generic-wrappers.patch`, generated: AngelScript has only the generic calling convention under Emscripten (`AS_MAX_PORTABILITY`), so each of BARb's native registrations (`asMETHOD(c, m), asCALL_THISCALL` and the like, in `src/circuit/script/`) becomes a `CIRCUIT_AS_*` macro. `scripts/barb-generic-wrappers.sh` rewrites the files; `scripts/barb-patch.sh write <engine clone>` makes the patch from the pinned commit, and `scripts/check.sh` fails when the committed patch is not the one it writes.
2. `barb.patch`, by hand, on top of it:
   - `src/circuit/script/ScriptGeneric.h` (new): the macros. Natively each is the original `asMETHOD(c, m), conv`; under portability a captureless lambda that calls the function through BARb's own asbind20 (argument and return marshalling).
   - aatc's containers left out under portability (BAR's scripts use none of them; `array` and `dictionary` have generic versions).
   - The message callback with AngelScript's documented one-argument signature (wasm checks a call's signature; native code ignored the extra argument).
   - Two `<cstdlib>` includes that libc++ needs.
   - The AI option `job_threads`: the number of BARb's job threads (1 to 8). BARb's own rule is every core but one, from 2 to 8; in the browser each thread is a Web Worker, so the skirmish page asks for 2 (`pages/player/skirmish/choices.mjs`).

Only a build with BARb compiles any of this: `WASM_AIS=barb scripts/build-wasm.sh` (`docs/building.md`), whose objects the series' `RecoilWasm.cmake` links into the static AI table beside NullAI. The engine the site serves for replays (`WASM_AIS=nullai`) and the native recorder (`AI_TYPES=NONE`) do not build BARb, which is why these series are outside `engine/versions/` (the recording's sources).

## On a new BARb commit

Run `scripts/barb-patch.sh write <engine clone>`, then apply both patches; when `barb.patch` no longer applies, redo its five small hunks by hand and write it again with `git diff --full-index` from the generated state.

## Upstream

These changes do nothing natively and make BARb build on any platform without AngelScript's native calls. Offering them to BARb would remove this series: `ScriptGeneric.h` and the macro form of the registrations (the generated patch), the message callback's signature and the includes (plain fixes), aatc behind `AS_MAX_PORTABILITY`, and the `job_threads` option.
