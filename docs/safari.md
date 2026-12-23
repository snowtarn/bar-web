# Safari: local engine, local site, memory over time

How to try a change to the engine or the pages in Safari (and Chrome) on a Mac, and how to see
a page's memory over time there. It takes two machines: a Linux development machine, where the
checkout is and every command here runs, and "the Mac", which only runs the browsers (and, if
wanted, one logging script). The setup this is written for is a Linux virtual machine on the Mac
itself. The Mac then reaches the server's ports as its own `127.0.0.1`, and the two share a folder.

## On the Mac, once per session

1. `safaridriver -p 4444` running (Safari's WebDriver; `safaridriver --enable` once, and Safari's
   Develop menu: "Allow Remote Automation").
2. The display awake for the whole run: `caffeinate -d` in a terminal. A sleeping or locked
   display makes every page `visibilityState: hidden`: timers and frames are throttled and every
   number is wrong. The Safari helper refuses to measure then (`HiddenWindowError`).
3. Chrome (for comparisons) with its DevTools port open, as for the other host runs
   ([testing.md](testing.md), "Host browser").
4. Optional, for the browser's own memory figure: `scripts/mac-memory-log.sh FILE` (copy it to the
   Mac; FILE where the development machine can read it, such as a shared folder), see "The Mac's
   figure" below.

On the development machine: `export BAR_WEB_SAFARI_WEBDRIVER=http://<host IP>:4444`, with the
Mac's address as the development machine reaches it (none is kept in the repository; it is the same
host as in `BAR_WEB_HOST_CDP`).

## 1. The engine packages: `scripts/build-local-engine.sh`

Builds the site's two engine packages (the default engine and the one with BARb) exactly as the
deploy does (`scripts/build-site-engine.sh`: the engine source made from this checkout's patch
series, wasm64 and wasm32 built from that one source, one package carrying both), in a kept work
folder (`$BAR_WEB_ROOT/builds/live<version>/site-work`), under the heavy lock and niced. Prints the
two package folders. An unchanged checkout rebuilds nothing (ninja, ccache) and prints the same
packages (a package of the same contents is kept, not made again); a change to `engine/` relinks
(a minute or two per build, four builds). The first build in an empty work folder takes about an
hour.

Why not `scripts/package-engine.sh --wasm32` on the kept builds: the kept `wasm64-web` and
`wasm64-web-barb` builds (the engine viewer's and the built-site check's) are configured from older
source trees than the kept wasm32 ones, and a package must carry two builds of one source; it
refuses otherwise ("is not built from ...").

The deployed engine is the one of the deployed commit's engine key (`scripts/engine-key.sh`; the
dev deploy builds a key without a package on GitHub's runner, `site-engine.yml`), so a local build
of the same commit is the same engine (another package id only where the build's paths differ).

## 2. The local site: `scripts/serve-local-site.sh`

Builds the site of this checkout with those packages and serves it as `check-site.sh
--engine-data` does: the built site with its own headers on `http://127.0.0.1:8350` and a data host
on 8351 that holds only the packages and stands in for the published data host (every other file
is asked of it and cached in `$BAR_WEB_ROOT/cache/local-site/upstream`). Prints the skirmish's
address, then serves until stopped (Ctrl-C, or `kill` of the script's PID). `--packages DEFAULT
BARB` skips the build step; `--port N` moves both ports.

The Mac opens `http://127.0.0.1:8350/...` as it is when the two ports are forwarded to it (a
virtual machine's tool usually does that; between two machines, `ssh -L` for both ports), and
127.0.0.1 is a secure context in both browsers, so the page is cross-origin isolated as on the
real site. Open that address, not `localhost`: the data host allows the site's origin by name.
The ports stay the same, so a browser's stored game files make the second visit warm.

## 3. Memory over time: `memory=1` and `tests/browser/src/memory-run.ts`

The skirmish page's `memory=1` turns on its memory instruments (debug only; off otherwise):

- `pageMemory()` in the page (from the page's start): `{latest, growths, samples}`, a sample a
  second (`pages/player/memory/memory-watch.mjs`): `wasmMb` (the engine's linear memory: its
  wasm Memory's size, which only grows), `gpuMb` (what the renderer allocated on the GPU),
  `jsHeapMb` (Chrome only), `uaMb` (Chrome only, every 10 s: the browser's own measure of the
  page with its workers, `measureUserAgentSpecificMemory`), `frame`, `units`, and two censuses
  (`pages/player/memory/census.mjs`): `page` (the page's own: workers, audio contexts, decoded
  audio, object URLs, image bitmaps, offscreen canvases, message channels, WebGL textures,
  WebGPU buffers and textures with bytes) and `worker` (the simulation worker's, as its progress
  messages bring it: the workers it made, the engine's threads among them). A count `x` is made,
  `xGone` let go of.
- Without `memory=1` the page still reports the engine's memory in its usage statistics, once a
  minute (`skirmish_progress`'s `memory_mb`, by 64 MiB; [telemetry.md](telemetry.md)).

`memory-run.ts` opens a page in Safari or the host's Chrome and samples it every few seconds until
the time is up or the page is lost:

```sh
cd tests/browser
node src/memory-run.ts --browser safari \
  --url 'http://127.0.0.1:8350/play?start=1&map=great-divide&player=barb-hard&teams=0:barb-hard:cortex,1:barb-hard:armada,1:barb-hard:legion&memory=1' \
  --out ~/bar-web/runs/<date>-safari-memory --minutes 10 [--mac-log FILE]
```

It writes `samples.json`, `samples.csv`, `memory.svg` (MiB over time) and `counts.svg` (what the
censuses count alive), and `playing.png` once units are on the map. A reload (Safari's memory kill
reloads the page with "This webpage was reloaded because it was using significant memory") is
logged and counted; a lost session ends the run. `--browser chrome` runs the same in Chrome on the
host (under the host-browser lock).

## The Mac's figure

A page cannot see its own process's memory in Safari; WebKit's kill is decided on the web
content process's physical footprint. `scripts/mac-memory-log.sh FILE [SECONDS]` (run on the Mac)
appends `epoch,pid,command,mem` lines from `top` for every Safari, WebKit and Chrome process;
`memory-run.ts --mac-log FILE` joins the largest WebKit (or Chrome helper) process to each sample
(`macMb`, the "Mac: web process" line of the chart; `top` cuts names to 16 characters, so the web
content, GPU and network processes are all `com.apple.WebKit`, and the largest is the page's). For a closer look at one moment: `footprint <pid>`,
`vmmap --summary <pid>` and `sample <pid> 2` on the Mac (the process's pid from Activity Monitor:
"Safari Web Content" with the page's address).

## The Safari helper: `tests/browser/src/safari.ts`

`withSafari(safariUrl(), async (session) => ...)` makes a session (window maximised), runs the
body and always deletes the session, also on errors and Ctrl-C. `session.go(url)`,
`session.evaluate(expression)` (a promise is awaited; a page error is thrown with its stack),
`session.execute(script, args)`, `session.screenshot(path)`, `session.requireVisible()`. Every
request carries `Host: localhost:4444` (safaridriver refuses other Host values; Node's fetch cannot
set it, so it uses `node:http`).

## Pitfalls

- One WebDriver session at a time on the Mac. A new session while another is open fails with
  "already paired" (`SafariPairedError`): someone else is driving Safari; never delete a session
  that is not yours.
- Hidden window: see above. Maximising the window (the helper does) makes it visible when the
  display is awake.
- Safari's first load of a skirmish is cold (about 40 s to the first units); the second is warm.
- Safari's memory kill takes the WebDriver session with it ("invalid session id"); the samples up
  to then are what there is. The page's own numbers (`wasmMb`, `gpuMb`, the censuses) stay flat
  through a kill of this kind: only the Mac's figure shows it.
- The engine viewer (`/replays/engine/...`) needs Memory64, which Safari lacks; in Safari only the
  skirmish runs the engine (wasm32).
- A small test page on another port (a scratch `serve-site.sh` folder) is the quickest way to try
  one browser behaviour in isolation; keep such runs short (tens of seconds) when they grow: the
  Mac swaps tens of gigabytes before Safari gives up.

## BigInts beside a large shared memory

- **The rule:** Safari does not collect BigInts made in a worker that holds a large shared
  `WebAssembly.Memory` in time (a worker making them in a loop grows by about 700 MB a second
  beside a 2.7 GiB memory, and stays flat beside a small one or with numbers instead). Keep
  64-bit values off hot paths between wasm and JavaScript in workers.
- **The engine's clocks:** every `clock_gettime` ends in Emscripten's `clock_time_get` import,
  whose arguments are BigInts. `engine/recoil/wasm/ClockNow.cpp` wraps it to read the same clocks
  through the double-returning `emscripten_get_now` and `emscripten_date_now`.
- **The sign:** the Mac's figure grows while `pageMemory()` is flat, and the growth is "WebKit
  malloc" (`footprint <pid>`); then look for BigInts (i64 imports and exports, `HEAP64`,
  `getBigInt64`) on hot paths in workers.
