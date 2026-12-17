# The site and its data: addresses, caching and headers

How the built site and the published data are served: the site's addresses, each file's cache lifetime and encoding, the content security policy and the other headers, and indexing by search engines. The site is built by `scripts/build-site.sh` (`pages/site/build-site.ts`); the data is published by the replay tool ([pipeline.md](pipeline.md)).

## One build, configured per site

A site is made in two steps (`scripts/build-site.sh`; both in one go by default). The build (`--build-only`, `pages/site/site-build.ts`) is everything that does not depend on where the site is served: the bundles, the unconfigured pages and the engines' scripts, with `build.json` naming it `<commit>-<hash of its files>`. Its configuration for one site (`--from-build DIR`) writes what does: `site.json` (with `build`), each page's configuration block, the landing page's hints and canonical link, the engines' manifests, `_headers` (policies, noindex), `robots.txt` and `sitemap.xml`. It bundles nothing, so every environment serves the same code byte for byte: production serves a build dev served first (bar-main's `ship site prod`).

A site reads a list of data sources (`--data`, given in order): `site.json`'s `data` is the first, `fallbackData` the rest. The content store's files the first lacks (404) are asked of the next ones (`pages/shared/data-sources.mjs`), and each engine package is named at the first source that has it, when the site is configured. The replay lists follow the sources too: the landing page shows each source's list (and engine-replay list) merged in the chosen order, each entry's files read from its own source, and an id in two sources is the first's (`pages/landing/list-source.mjs` `loadLists`, `withRepeats`: every list but the last is read whole for its ids, which is cheap while the first source is dev's own small list). A source whose list is missing or fails is left out while another's loads. The watch page finds a replay's details in the first source that has them, and the engine page looks a replay up in each source's engine index in turn. The count over the lists can count a replay in two sources twice. Production has one source, so nothing changes there.

## The site's addresses

The build lays the site out by itself (`pages/site/site-layout.ts`), whatever the sources' folders: the pages under `/replays`, served without `.html` (Workers static assets' `html_handling: "auto-trailing-slash"`: `/replays` answers `replays.html`, `/replays/watch` answers `replays/watch.html`, and `/replays/` and `/replays.html` redirect to `/replays`), and everything they load under `/code/`, by the pages' source folders. `site.json` names the pages' addresses (`home`, `pages`), and the pages' scripts link each other through it; a link written in a page's HTML to another page is rewritten by the build to that page's address.

Every page outside a game has the site's header (`pages/ui/site-nav.mjs`): tabs Replays, Play, Open games and Lobby (the last two only on a site built with `--online`), the page's own marked, and the settings.

| Page | Address | File |
| --- | --- | --- |
| landing page | `/replays` (`/` redirects there, 302) | `replays.html` |
| watch page | `/replays/watch/<id>?t=…&cam=…` | `replays/watch.html`, its web manifest `replays/watch.webmanifest` (scope `/replays/watch`) |
| engine page | `/replays/engine/<id>` | `replays/engine.html`; the engine's script folder is `/engine/<id>/` |
| Play (skirmish page) | `/play` (the old `/skirmish` redirects there, 301) | `play.html`; runs the engine like the engine page (same policy and isolation); a phone plays it by touch (`skirmish/touch-play.mjs`: tap, double tap, hold, pinch) after a note with the download size; a device without the memory gets a note saying so |
| Lobby (BAR's server) | `/lobby` | `lobby.html`; the old `/online` and `/multiplayer` redirect to it (301); only on a site built with `--online` (dev and production, `ship.toml`'s `online`), whether indexed or not; not in the sitemap; its policy reaches the hosted relay (`DEFAULT_RELAY`), BAR's live content host and loopback |
| room page (play with friends) | `/room` (a new room: its address shown at once) and `/room/<id>` (a rewrite to the same page) | `room.html`; only on a site built with `--online`; where the site's Worker has no rooms (`/rooms/...`) it says so |
| Open games | `/games` | `games.html`; the rooms by link listed for anyone (`GET /rooms/list`, at most 50, nearest first), refreshed in place every 15 s while shown; only on a site built with `--online` |
| feedback | `POST /feedback` | the site Worker |

A redirect keeps the request's query when its destination has none; `engine.html` and the folder `engine/` are served side by side. `_redirects` holds the rule `/` to `/replays` (302) and, for each of the two replay pages, a rewrite (code 200: the address stays) of `/replays/watch/*` to `/replays/watch` and `/replays/engine/*` to `/replays/engine`, so that a replay's address answers its page; besides, the old `/skirmish` goes to `/play` for good (301), and on a site with the lobby `/online` and `/multiplayer` to `/lobby` (301) and `/room/*` is a rewrite to `/room`; no other address is redirected, and `_headers` gives the replay's address its page's policy. The code under `/code/` is shared by every page, and the pages name it by absolute paths (`/code/…`), which is what lets a page work one level deeper, at `/replays/watch/<id>`.

## Link previews

Discord, Slack, X and iMessage read the HTML of a shared link and run no script, so a replay's watch address (`/replays/watch/<id>`, with or without `t=`, `cam=`) is answered by the site Worker (bar-infra `workers/site/src/previews.mjs`; `assets.run_worker_first` names `/replays/watch/*`): it takes the watch page from the static assets (the rewrite above still applies) and puts the preview's tags after the page's `<meta charset>`: `og:type`, `og:site_name`, `og:title` ("A vs B on <map>"; a game with more than two players a side starts with its size, "8v8: A, B +6 vs C, D +6"), `og:description` (players, length, date), `og:url` (the address as asked, so `t=` and `cam=` stay), `og:image` and `twitter:image` (the replay's preview card on the data host, `replays/cards/<id>.jpg`, 1200 by 630, immutable, when its index entry names a `card`; else the map's thumbnail, `replays/thumbs/<map>.jpg`, up to 768 by 432), `twitter:card` (`summary_large_image`) and the card's title and description. The replay comes from `replays/index.json` on the data host (found through `site.json`'s `data`), kept by the edge for a minute. A replay the index does not list, or an index that does not answer within 1.5 s, gets the generic title and description and no picture (`summary`). The page's own headers (policy, no-cache) are kept; its validators are not, since its body differs. Only `GET` and `HEAD` for a 32-digit id are handled; every other address goes to the assets as before.

## Packages

The pages' code is in packages, one folder each under `pages/`. `pages/packages.json` names them, the packages each one uses, what it reaches outside `pages/` and what it offers the tools:

| Package | Holds | Uses |
| --- | --- | --- |
| `landing` | the landing page: the list, its filters and cards, fetching ahead; the list's orders (`orders.mjs`, with which `replay index` writes the list) | `ui`, `shared`, `usage` |
| `player` | the replayer: the watch page (`watch/`), the engine viewer (`viewer/`, and the engine in the page, `replay/`), and what only they use: their interface (`ui/`: playback bar, panels, settings, the interface's demo page), `sound/`, `cursors/`, debug mode (`debug/`) and the replay's data (`data/`: the replay file, tracks, BAR's packages; the replay tool reads the same modules) | `ui`, `shared`, `usage` |
| `ui` | the one style: the tokens and shared rules (`ui.css`), the components both pages use (DOM helpers, icons, a stopped page's card and the problems it names, toasts, retrying, the layout, sharing a link, the device's description and the information block, what the engine needs of a device), the feedback form (`feedback/`) and the site's icon | `shared`, `usage` |
| `usage` | usage statistics and the page's error watch ([telemetry.md](telemetry.md)) | `shared` |
| `shared` | data helpers both pages need: the site's configuration (`site-config.mjs`) and address rule (`own-address.mjs`), the pages' and the data's addresses (`page-addresses.mjs`), a recorded replay found by its id (`replay-lookup.mjs`), a replay's id (`replay-id.mjs`), this browser's storage and settings (`storage.mjs`, `settings-store.mjs`) | none |
| `not-found` | the page for an address the site has not: the site's header and ways back, with no script | `ui`, `landing`, `player` |
| `site` | the site builder (`build-site.ts` and its parts) and the checks on the pages' imports (`page-imports.ts`, `package-boundaries.ts`) | `shared`, `usage` |

A module, a test too, imports only from its own package and the packages it uses, never another package's tests or the files it keeps `internal`, and outside `pages/` only what its package `reaches` (the player the renderer's bundles, the engine's node helpers and test fixtures; the landing page's tests the replay index's writer). The replay tool (`tools/replay/`) imports from a package only what the package offers under `tools`: the landing page's `orders.mjs`, the player's `data/` and `replay/sync-check.mjs`. The landing page and the player use neither each other: they meet only through the addresses below. `scripts/check.sh` checks this with `pages/site/package-boundaries.ts` over `pages/` and `tools/`, which also fails on a folder under `pages/` that is no package.

The build still makes one site of them: `site-layout.ts` names each page's HTML in its package (`pages/landing/index.html`, `pages/player/watch/index.html`, `pages/player/viewer/index.html`), each page is bundled with what it imports, and its code goes under `/code/` by its source folder (`/code/landing/`, `/code/player/watch/`, `/code/player/viewer/`, `/code/player/replay/`, ...), one deploy, every file hashed, each page with its own policy (below). Unbundled, a server serves `pages/` at `/pages/`; where `site.json` names no pages' addresses, each page finds the others there (`shared/page-addresses.mjs`).

Moving the landing page to a repository of its own takes `pages/landing/` with `pages/ui/`, `pages/shared/` and `pages/usage/` (as a package both repositories install, or copied), and nothing of the player. Two things would follow it: `replay index` (`tools/replay/src/index/`) imports the list's orders and ranking from `pages/landing/`, and the site's build takes the landing page's HTML from `site-layout.ts`; the links below stay as they are.

## Between the landing page and the player

The two pages link by address alone, made in `shared/` from the site's configuration:

- **Replay ids:** 32 hexadecimal digits, lower case (`shared/replay-id.mjs`; BAR's own, also in its replay links). The landing page takes one from a pasted link; the engine page's `replay=` takes a link or an id; a recorded replay's details are `replays/<id>.json` beside the list's head (`replay index`).
- **Landing page to watch page** (`watchHref`): `<watch>/<id>`, the id alone; where the watch page is a file (the repository's, on a development server: `/pages/player/watch/index.html`) its path cannot take it, so `<watch>?replay=<id>`. The page finds the rest by the replay's details file, `replays/<id>.json` at the data host (asked first, by the early fetch, and read once per page): its recording's folder and its map's minimap; the content store is the site's (`<data>content/`). The addresses in the details file go through the site's address rule, and a replay the site has no details for, or whose details are refused, is told as "This replay is not here". A link carries no address of its own: `rec=`, `content=` and `minimap=` do not exist. A development server or a check that serves a recording from a folder writes its details file there (`tests/browser/src/local-replay.ts`, `scripts/lib.sh` `write_local_details`), with the site's data on its own origin.
- **Landing page to engine page** (`engineHref`): for a replay the data host mirrors, `<engine>/<id>`: the page takes the engine's manifest (`site.json`'s `engine.manifest`), the content store (`<data>content/`) and the engine index (`engine.index`) from the site, so it asks nothing of BAR's servers. A replay that is not mirrored (a pasted BAR link) is `<engine>?replay=<id>`, which asks BAR's replay API. `manifest=`, `index=` and `api=` remain on the engine page for tests.
- **Shared moments:** a watch page's share link is its address with the moment added: `t=` (game time), `cam=` (camera), `graph=`, `fog=`, `follow=` (`player/ui/share-link.mjs`); every other parameter is kept. A share link names the replay by its id, so it keeps working when the replay is published again: the details file names the current copy.
- **Player to landing page:** `site.json`'s `home`, a path on the site's origin, with no parameters: the house button in the playback bar and the "All replays" action of a stopped page's card. The landing page's own parameters are what a link to it may carry: its filters `q`, `map`, `size`, `len`, `since`, `tech`, `tag` (`?tag=TAG`, what a card's tag chip links to), `sort` and `all` (`landing/filter.mjs`), and `replay=LINK`, a replay link put in its search bar.
- **Fetching ahead:** the landing page fetches the watch page's code into the browser's cache while the visitor chooses; the build hands it the code's hashed names, relative to the watch page (`SITE_WATCH_CODE`, `site-pages.ts`), and the top replay's first files come from its details file's `ahead`.
- **This device:** both pages keep settings in `localStorage` under `bar-web.<name>` (`shared/settings-store.mjs`); the feedback form's draft and the toasts already seen are kept once for every page.

## Browsers the site supports

The pages' code is built for ES2023 (`target` in `pages/site/site-bundle.ts`; esbuild refuses
syntax it cannot lower to it) and uses ES2023's library without bringing it along, so the oldest
browsers that run the pages are Chrome and Edge 110, Safari 16 and Firefox 115. Recorded replays
then need WebGPU or WebGL2; engine replays and skirmishes also need 64-bit WebAssembly memory
(wasm64) and a cross-origin isolated page. An older browser is told so by
`pages/ui/old-browser.mjs`, every page's first module script, written in syntax old browsers
parse: it tests for the ES2023 library and shows a plain note asking to update (on a Mac's
Safari also offering Chrome or Firefox; on iOS only updating helps). A browser without module
scripts (before 2017) sees nothing.

## Cache lifetimes

| Files | Why the URL never changes content | `Cache-Control` |
| --- | --- | --- |
| content by SHA-256 (models, textures, the phone ASTC/ETC2 sets, minimaps, icons, sounds) | the name is the hash | `public, max-age=31536000, immutable` |
| BAR's pool files and the game's packages (`pool/xx/<md5>.gz`, `packages/<md5>.sdp`) | named by their md5 | same |
| the maps' archives (`maps/<name>.sd7`) | the name carries the map's version and the uploader never overwrites an object | same (a map replaced under its name needs a new name: a cached copy would not be fetched again) |
| the game's package index (`rapid/repos-cdn.beyondallreason.dev/byar/versions.gz`) | grows with every mirrored game version: the uploader rewrites it | `public, max-age=60, stale-while-revalidate=600`; **not immutable** |
| every file under a recording's key (header, chunks, tracks, manifest, assets list, stats, cameras, thumbnail, `thin/`) | the key changes with any input and a key is never rewritten | `public, max-age=31536000, immutable` |
| site bundles: JS, CSS, workers, icons, the engine's script | every one carries its content's hash in its name (`scripts/build-site.sh`: each page's module scripts, inline ones too, bundled into one file per script; workers bundled first and their hashed names written into the code that starts them, a worker's name hashed from its bytes and the content security policy its path is served with on a neutral site, since the browser keeps that policy with the cached file and runs the worker under it (a change of the policy's rules with the bytes unchanged gives a new name: `workerPolicy` in `pages/site/site-json.ts`, `neutralConfig` in `site-build.ts`; a change of a site's data sources alone does not, so a browser that keeps such a worker runs it under the old sources until the next change of the rules: keep a site's data sources stable); esbuild's chunks; stylesheets; icons); the engine's script keeps its name in the engine build's folder, whose name ends in the package's hash | hashed: `public, max-age=31536000, immutable` |
| the pages, `site.json`, `debug/config.json`, the web manifest, the engine page's manifest | fixed names (the pages' addresses are the share links) | `no-cache` (asked again with a validator: a 304 of a few hundred bytes) |
| `replays/index.json`, the paged lists' heads (`replays/list.json`, `replays/engine-list.json`), `replays/<id>.json` | fixed names, must change | `public, max-age=60, stale-while-revalidate=600` |
| the paged lists' pages and search files (`replays/pages/<hash>-<salt>.json`) | named by content and writer, never change | `public, max-age=31536000, immutable` |

The site's `_headers` keeps the hashed files with a few path patterns, `/code/*` and `/engine/*/spring-headless.js` (`KEPT_PATTERNS` in `pages/site/build-site.ts`; the build refuses a site where they do not match exactly the hashed files), whatever their number (the host takes at most 100 rules; bar-main's releases find the hashed files by these patterns and carry and drop the files of past versions without touching the rules). A name that is not there, such as a chunk of a version no release keeps, is answered 404 under those rules too; that is harmless, since a hashed name never comes to mean another file, and a new page is served only once the release's expand step has put its files everywhere. A rule per kind of file there (`/code/*.mjs`, …) also gives the files their content type from the site's one table of file kinds (`pages/site/file-rules.ts`: per extension the content type, whether the host compresses it, and the cache class, hashed or asked again). The build fails on a file whose extension has no rule, a file whose name does not match its class, and a compressible rule whose type Cloudflare does not compress (Lua as `text/x-lua` was such a type: it is served as `text/plain`); the reference check (`tests/browser/src/site-references.ts`) compares each file's served type with its rule, on the host too. The bundler also fails on an address made from a module's own that it cannot follow (`new URL(<anything but a literal path>, import.meta.url)`): the file it names would not be copied into the site. In the bucket the header is object metadata set at upload, so every object carries its own; the CDN caches all of the data host with "respect origin" for the edge lifetime. The site Worker sets the headers of its own files.

## Encodings: compressed once, never twice

- **Recording files** (`*.br`: chunks, tracks, header) are stored Brotli 9 and served as stored: `Content-Encoding: br` and `Cache-Control: public, max-age=31536000, immutable, no-transform` (`no-transform` keeps a proxy or CDN from decoding or encoding them again; the dev server sends it too). The CDN does not compress a response that already has a `Content-Encoding`.
- **Content files** (`pool/xx/<md5>.gz`, `sha256/xx/<hash>.gz`) are gzip files that the page unpacks itself (`pages/player/watch/assets.mjs`). They are stored **without** `Content-Encoding` (`application/octet-stream`, which the CDN does not compress). With `Content-Encoding: gzip` the browser would unpack them, and a cross-origin page cannot see that header unless `Access-Control-Expose-Headers: Content-Encoding` is set (it is not CORS-safelisted), so the page would try to unpack them a second time and fail.
- **Maps and packages** are `application/octet-stream` without `Content-Encoding`: the archive is 7z, the package gzip.
- **JSON** (manifests, assets lists, statistics, the index, the lists) is stored plain and compressed on the way by the CDN for each request.

`scripts/check-encoding.sh` checks that the data host keeps these encodings apart ([testing.md](testing.md)).

## Content security policy and other headers

The built site's `_headers` (`scripts/build-site.sh`; the policy is made by `pages/site/site-policy.ts` from the site's own `site.json`, [interface-guide.md](interface-guide.md), "Addresses") gives every response the hardening headers and a base policy, and each page (its address and the folder of its code) its page's policy in place of the base one (`! Content-Security-Policy`, then the page's: one policy per response, never two joined). The folder covers the page, its scripts and the workers it starts: a worker's policy is the one its own script is served with. Every other origin is named exactly; nothing is wildcarded.

| Kind | Paths | Policy |
| --- | --- | --- |
| every response | `/*` | `default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` |
| landing page | `/replays`, `/code/landing/*` | the base, with `img-src 'self' <named>`, `script-src 'self' [beacon script host]`, `connect-src 'self' <named> <posts> [beacon report host]` |
| watch page and its decoder worker | `/replays/watch`, `/code/player/watch/*` | the base, with `script-src 'self' [beacon script host]`, `worker-src 'self'`, `connect-src 'self' <named> <posts> [beacon report host]`, `manifest-src 'self'`, `media-src blob:` |
| engine page and skirmish page, their workers, the engine's script (its threads) | `/replays/engine`, `/play`, `/code/player/viewer/*`, `/code/player/replay/*`, `/code/player/skirmish/*`, `/engine/*` | the base, with `script-src 'self' ['wasm-unsafe-eval']`, `worker-src 'self'`, `img-src 'self' <named>`, `connect-src 'self' <named> <posts> [online]`, `media-src blob:`, [`frame-ancestors 'self'`] |
| online pages, on a site with BAR online | `/lobby`, `/room`, `/room/*`, `/games`, `/code/player/spectate/*` | the base, with `script-src 'self'`, `worker-src 'self'`, `img-src 'self' <named>`, `connect-src 'self' <named> <posts> <online>`, `frame-src 'self'` |

`<named>` is the origins `site.json` names for fetching (`data`, `engine.build`, `engine.index`: `namedOrigins` in `pages/shared/site-config.mjs`, the same list the pages' address rule allows); `<posts>` the origins of `feedback` and `usage.events` when they are not paths on the site; the Web Analytics beacon's two hosts (`https://static.cloudflareinsights.com` for the script, `https://cloudflareinsights.com` for its reports) only on a site built with `--web-analytics`, and only on the landing and watch pages; `'wasm-unsafe-eval'` only on a site built with `--engine`. `<online>`, on a site with BAR online, is the hosted relay (https and wss), the live content's origin and loopback http and ws for the user's own bridge and gateway (`online` in `site-policy.ts`); the engine pages get it bracketed (of the relay its wss only), with `frame-ancestors 'self'` since the online page frames them.

| Directive | Value | Why |
| --- | --- | --- |
| `default-src` | `'none'` | everything not named below is refused: fonts, media (but the music's `blob:` tracks), frames, objects, prefetches |
| `script-src` | `'self'` | every script is a file on the site, bundled and named by its hash; the build turns inline module scripts into files, so no inline script remains and none is allowed (no `'unsafe-inline'`, no hash, no `'unsafe-eval'`: no page or bundle uses `eval` or `new Function`, nor does the engine's Emscripten script) |
| `script-src` | `https://static.cloudflareinsights.com` (landing, watch; beacon on) | the Web Analytics beacon's script, added by `usage/web-analytics.mjs` |
| `script-src` | `'wasm-unsafe-eval'` (engine page; engine on) | the engine's wasm is compiled with `WebAssembly.instantiateStreaming` in the simulation worker; without it the compilation is refused. CSP Level 3's keyword for WebAssembly alone (it allows no JavaScript `eval`). `WebAssembly.validate`, which the landing and engine pages use to test for 64-bit memory, is not governed by it |
| `worker-src` | `'self'` (watch, engine) | the watch page's decoder worker; the engine page's simulation and fallback workers; the engine's threads, which its script starts from its own address on the site. No `blob:` worker is started |
| `connect-src` | `'self'` | `site.json`, `debug/config.json`, the engine page's manifest, `POST /feedback`, the landing page fetching the watch page's code ahead |
| `connect-src` | `<named>` | the replay list and its pages, details, recordings, content, the engine index, the engine's wasm and data files |
| `connect-src` | `<posts>`, `https://cloudflareinsights.com` (beacon on) | feedback or usage events on another host; the beacon's reports |
| `img-src` | `'self'` | the site's icon |
| `img-src` | `<named>` (landing, engine and skirmish pages) | the cards' thumbnails at the data host, and the skirmish setup card's map pictures. The watch page draws on canvases from fetched bytes and loads no image element; no page uses `data:` or `blob:` images |
| `style-src` | `'self'` | the bundled stylesheets; the build moves each page's inline `<style>` into a hashed stylesheet, so none remains. Scripts set styles through the CSSOM (`element.style`), which the policy does not govern; no page writes a `style` attribute |
| `manifest-src` | `'self'` (watch) | the installed app's web manifest |
| `media-src` | `blob:` (watch, engine and skirmish pages) | BAR's music: each track's bytes, read from the game's files, play on an audio element through a `blob:` address (`player/sound/music-player.mjs`); no other media is loaded |
| `base-uri` | `'none'` | no page has a `<base>`; an injected one could redirect relative addresses |
| `form-action` | `'self'` | the engine page's "Watch" form and the landing page's filters are handled by scripts; nothing posts a form elsewhere |
| `frame-ancestors` | `'none'` | no page is meant to be framed (clickjacking); only a header can say this, not a `<meta>` |

Beside the policy, on every response:

- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`: a share link's address with its query never leaves the site, only its origin. Not `same-origin` or `no-referrer`, which would make the `Origin` of the usage events' cross-origin `sendBeacon` posts `null`, and their endpoint accepts the site's origin only.
- `Permissions-Policy` turning off what no page uses (`accelerometer`, `camera`, `display-capture`, `geolocation`, `gyroscope`, `hid`, `idle-detection`, `magnetometer`, `microphone`, `midi`, `payment`, `publickey-credentials-get`, `serial`, `usb`, `xr-spatial-tracking`; only features Chromium recognises are listed, as it warns about others, and Bluetooth is not one); fullscreen, clipboard writing and autoplay after a tap are used and stay as browsers default them.
- No `Strict-Transport-Security`: the site hosts are under `.dev`, which browsers already know as https only.
- Cross-origin isolation (COOP/COEP) only on the engine page's paths, which need `SharedArrayBuffer` for the engine's threads.

**Checked:** `site-policy.test.ts` (a site with engine, beacon and events and one with neither: exact policies per path, one per response); the headless test `site-policy.test.ts` (a built site served with its `_headers`: the landing, watch and engine pages load with no violation, the beacon loads and reports, an injected inline script and a script from another origin are refused and reported, a `blob:` track plays on the watch, engine and skirmish pages and is refused on the landing page, a worker started by a worker on the engine and skirmish pages, as the fallback worker is, reads BAR's live content on bar-live); `site-bundle.test.ts` (a worker's name changes with its policy); every built-site and hosted check (`check-site.sh --built`, `--engine-data`, `--hosted`) collects the violations of the page and of every worker it starts, the engine's threads included (`src/policy-violations.ts`), and fails on any. The repository's own development pages, the exported demo (`scripts/export-watch-site.sh`, served by `scripts/serve-site.sh`) and the checks on a published folder (`check-site.sh --site`, `--published`) are served without a policy: their pages are not bundled and keep inline module scripts.

## Search engines

A site built without `--indexable ORIGIN` (dev, behind a login) answers every response with `X-Robots-Tag: noindex, nofollow` and serves a `robots.txt` that disallows everything. Built with the site's public origin (production), it has no `X-Robots-Tag`, a `robots.txt` that allows crawling and names `<origin>/sitemap.xml`, a sitemap listing the landing page (the watch and engine pages take a replay by query string and are not listed) and a canonical link on the landing page (`pages/site/site-indexing.ts`). The zone's managed robots.txt (content signals) stays on: Cloudflare prepends its directives to the site's own file, so serving ours keeps them.
