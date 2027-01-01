# Usage telemetry

What the pages send, where it goes and how to read it. The event tables are generated from
the one definition the code uses (`pages/usage/catalogue.mjs`) and a test fails
while this file is out of date: regenerate the tables with
`node pages/usage/catalogue-doc.mjs`.

## What it is

- **Standard.** OpenTelemetry's log-record event model over OTLP/HTTP JSON: a request to
  `POST /v1/logs` on the site's own origin carries one resource (`service.name`,
  `session.id`, `bar.visitor`: the device's anonymous visitor id (see Who), `bar.page`, `bar.replay`, `bar.renderer`, `bar.profile`, `bar.input`,
  `bar.connection`, `bar.cores`, `bar.memory_gb`, `bar.pixel_ratio`, `bar.release`: the site's
  release, `bar.automated`: true when a test tool drives the browser (`navigator.webdriver`, or `bar-web-test` in the
  user agent, which our tools add: our checks and agents' runs; such sessions are kept apart in the data, not left out), `bar.dropped`: events the page
  dropped before sending, `bar.seq`: the batch's number in the page load, from 0) and a log
  record for each
  event (`eventName` and attributes). The page's own small sender writes it (the sender with the catalogue is 41.3 kB minified, 15.4 kB gzipped, loaded only when statistics
  are on; OpenTelemetry's browser SDK for logs alone is 45 kB minified, 14.2 kB gzipped, on top
  of the same catalogue and caps, and its logs packages are still 0.x); only the sender would change if the SDK were used.
- **When.** Batched: one request about every minute while something happened, and as the page
  is hidden (`fetch` with `keepalive`). Never per action, never during a
  frame (the frame meter only counts the time between animation frames). At most 120 requests
  and 1,500 events per page load, 16 kB a request, 32 kB a minute and 256 kB a page load
  (`pages/usage/byte-budget.mjs`); past those, events are dropped and counted (`bar.dropped`).
  Measured: a minute of watching is about 1 kB (two to four batches of 0.4-0.8 kB), a page load
  that only opens a replay about 1 kB, a detailed error 1-7 kB.
- **Delivery** (`pages/usage/delivery.mjs`). A batch whose request fails (network, server
  error) is tried again 2, 4 and 8 s later, a rate limit after the answer's `Retry-After` (60 s
  without one); one that fails while the page is hidden
  goes by `sendBeacon`. Requests carry the site's own cookies (`credentials: "same-origin"`, as
  `sendBeacon` does): the dev site is behind Cloudflare Access, which answers a request without
  its login cookie with a redirect, so without them nothing from dev arrives. What is unanswered when the page is hidden or left is kept on the device
  (at most 20 batches, 128 kB, 7 days) and sent again by the next page load with statistics on;
  switching statistics off forgets it. The endpoint only appends, so a batch sent twice is
  stored twice; analysis counts each (session, number) once (bar-infra's saved queries and
  `tools/usage/src/timeline.ts`), and a missing number is a batch that did not arrive.
- **Tabs that die** (`pages/usage/load-mark.mjs`). A tab killed for lack of memory sends nothing, so
  while a skirmish loads or runs the device's local storage holds a mark
  (`bar-web.usage.load.<start time>`: the state, step, seconds, whether hidden, the engine's word
  size), written at each step and every 5 s and removed when the game ends, fails or is left. The
  next page load with statistics on sends a mark left behind as `load_lost`, at once, and removes
  it. The tab of a mark holds a Web Lock of its name, which the browser frees when the tab dies, so
  a load running in another tab is never told. Without Web Locks no mark is made. With statistics
  off none is made or sent, and switching them off removes what is there.
- **Errors.** An error's class, its whole message, its stack frames (the site's own origin and
  every query string taken out; at most 30 frames, 4 kB), its causes, a signature (kind, message
  without numbers, first frame), for a load or engine failure the engine's last 20 log lines
  (2 kB; chat, players' names and network addresses taken out, `pages/player/spectate/log-lines.mjs`), and the page's state: loading or shown, the load step, the play head, the seconds since
  the page opened, the engine build. The message itself is not scrubbed: it is the program's own. Safeguards
  against spam (`pages/usage/error-limit.mjs`): only the first error of a signature is sent in
  full, at most 10 a page load and 3 a minute; every other one is counted and the counts go with
  the next batch (`error_repeat`); an error thrown every frame is one event and one count a
  minute. The Worker takes at most 4 such large records a request and 20 a page load and counts
  what it drops.
- **Who.** Two random ids, neither made from anything about the device or the person: the
  session id, new for each page load and kept in memory only, and the visitor id (`bar.visitor`,
  16 hex from `crypto.getRandomValues`), made on the first page load with statistics on and kept
  in the browser's local storage (`bar-web.usage.visitor`, `pages/usage/visitor.mjs`), so that a
  return visit can be told from a new one (retention). No cookie, no fingerprinting, no link to
  an account, no address stored. Where storage is refused there is no visitor id (the session id
  is not used in its place). Switching statistics off deletes the stored id (and the stored
  queue); switching them on again makes a new one. The Worker keeps it in the nullable
  `visitor` column of `batches` (a value that is not 16 hex is dropped, the batch is stored). With each
  batch the Worker also stores the request's Cloudflare Ray ID (`ray`: the 16 hex digits of the
  `cf-ray` header, without the data centre; null when missing or malformed), and with each
  refusal's count the refused request's ray: one per request, not an identifier of a person. The
  zone's request log has the same id (`rayName`), so a stored batch can be matched with its
  request's log row (see Matching with the request log). Off with the switch in the settings (remembered in the browser); the
  browser's Do Not Track and Global Privacy Control do not turn them off.
- **Old browsers.** A browser too old for the pages' bundles cannot run the sender. The script that
  tells its visitor so (`pages/ui/old-browser.mjs`) sends the one event `old_browser` itself
  (`pages/usage/lone-event.mjs`), once and without retries, with a session id and no visitor
  id, and not when the switch is off. A browser that only lacks a library function may run the sender too:
  its ordinary events then come under a session of their own.
- **Pages whose script did not load** have no sender either. The script every page carries
  (`pages/ui/page-files.mjs`) sends the one event `file_retry` with `gave_up` the same way when it
  shows its card. A try that helped is told by the page that then runs. "SCRIPT failed to load"
  (`error`, kind `resource`) never tells of the page's own script: the sender is part of it.
- **Pages.** The landing page, the watch page and the engine pages. The skirmish page and BAR
  online send as page `engine` (the Worker names three pages and holds no list of events; their
  events have their own names, below), and say which they are with `page_kind`: a local skirmish,
  a room by link's game, a game on BAR's server, an engine replay, a battle watched live, the BAR
  online page. A room by link's game carries the room's tag (`pages/player/skirmish/room-tag.mjs`: 16 hex
  of a SHA-256 of the room's id, not the id), the same for everyone in the room. The switch is in the settings only: the viewer's Advanced
  settings and the Settings panel of the landing page, the skirmish's setup card and BAR online
  (`pages/ui/usage-switch.mjs`); it is the same remembered choice for all. No page explains the
  statistics in its own copy.
- **Never sent.** Text a viewer typed (a search sends its length), a player's name (a followed
  player is a slot number), chat, positions, replay contents; for a skirmish or BAR online no
  account name, password, battle title or address, and no map that is not on the setup card's list
  (it counts as `other`), but for `sync_error`, which names the map and the game's version. Every field in the catalogue has a
  type or a closed list; the sender drops what does not fit.
- **A view** is ten seconds played (wall-clock, visible, not paused, not held), once per page
  load. The Worker counts one view per request that carries a `view` event.
- **Time watched** is told twice: `seconds` is wall-clock (visible, not paused, not held) and
  `video` the video played in that time, the play head's advance (a seek's jump is not counted;
  a stretch with a jump counts at the speed it had). At 4x, a minute is four minutes of
  video. `watch` carries both since the last heartbeat, `leave` the total of the page load;
  events from before it have no `video`: unknown, not zero. From an export CSV,
  `node tools/usage/src/watched.ts export.csv --by browser` totals both by group (os, browser,
  input, renderer, profile, connection, day, page; the export has no country), counting a
  resent batch's events once, and shows video/wall for the events that have `video`.

## Returning visitors

`scripts/telemetry-returning.py EXPORT.csv` (needs `uv`, no packages) reads a CSV export of the
`batches` table (the D1 console's export; the columns `id`, `session`, `visitor`, `seq` and
`records` are needed) and prints: batches without a visitor id, visitors, sessions per visitor, visitors with sessions
on two or more different (UTC) days, the days since the visitor's first visit of each session,
and the minutes watched by visitor. A batch stored twice counts once. Its tests are
`tests/unit/telemetry_returning_test.py`.

## Matching with the request log

Cloudflare's request log has the address, country and user agent of each request but not its
body; a stored batch has the session, number and visitor id but no address. The Ray ID is in
both. In bar-infra, `traffic-requests.sh` writes the log as CSV with `rayName` as its last
column, and `analytics.sh <env> traffic logs.csv [days]` prints the period's batches
(session, seq, visitor) and refusals (reason) with their requests' country, network (/64 for
IPv6, /24 for IPv4) and status; `node analytics/src/traffic.mjs EXPORT.csv logs.csv` does the
same for a CSV export of `batches` (bar-infra's `analytics/README.md`). The log is sampled
under load and kept 31 days: a batch whose request it lacks is shown without those columns.

## Where it goes

The site Worker (`POST /v1/logs`, `GET /views`) writes to the D1 database of the environment
(`bar-dev-telemetry`, `bar-telemetry`): one row in `batches` for each request, with the resource's
columns and the records as JSON, and a count for each replay and day in `views` and `totals`.
Batches are deleted after 90 days. The infrastructure repository's `production.md` and
`analytics/README.md` have the schema, the limits, the costs and the saved queries
(its `analytics.sh` script).

The landing page reads `GET /views` once per page load (the counts of replays with five views
or more, refreshed at most every ten minutes) for the count on a card and the order "Most watched".

# Events

## Measured

| Event | Fields | When |
| --- | --- | --- |
| `start` | orientation (portrait | landscape), width (compact | medium | expanded) | the page is ready and usage statistics are on: the viewport's orientation by its aspect, and its width's class (compact below 600 CSS pixels, medium below 840, expanded) |
| `turn` | to (portrait | landscape), width (compact | medium | expanded), state (loading | shown) | the viewport turned between portrait and landscape (a phone rotated, a window resized across square): the new orientation, its width's class, and whether the page was still loading |
| `load_stalled` | step (word), seconds (int) | an engine page's load had no news for a minute (no new step, byte, engine line or frame) and said so, though it goes on: the load's step and seconds since it began; once per load |
| `entry` | nav (navigate | reload | back_forward | prerender), from (word), browser_major (int?) | the page opened: the browser's navigation (navigate, reload: also the browser's own after it discarded the tab, back_forward) and where from (none, external, or this site's first path word), and the browser's major version (nothing else of its user agent is sent) |
| `old_browser` | browser_major (int?) | the page told a browser older than the site needs so (its major version; the only event of such a visit, sent at once: the sender may not run there) |
| `page_kind` | kind (skirmish | room_game | online_game | replay | live | online), room (word?) | the engine pages (one name in the statistics) say which they are: a local skirmish, a game in a room by link (room: the room's tag, the same for everyone in it), a game on BAR's server, an engine replay, a battle watched live, the BAR online page |
| `open` | length (int) | a replay's recording is opened |
| `first_picture` | ms (int), mbit (number?), recording_ms (int?), renderer_ms (int?), map_ms (int?), frame_ms (int?), picture_ms (int?) | the first picture is drawn (milliseconds since the page opened; the link's measured speed then, left out before it was measured), and how long the load waited in each of its steps: the recording, the renderer, the map, the first frame's data, the drawing |
| `ui_ready` | ms (int) | the page first takes input, once per page load (milliseconds since navigation start): a replay's controls, timeline and camera mounted; the Play page's Start usable; the landing page's first replay cards listed |
| `watch` | seconds (number), video (number?), position (int), speed (number), seeks (int), sound (on | off | none), hidden (bool), mbit (number?), kb (int?) | every minute while something happened, and as the page is hidden (hidden: sent then; playback may go on when the page is shown again): seconds watched (wall-clock) and video seconds played (the play head's advance, not seeks; missing in older events), the play head, the seeks begun (also one that another seek replaced before it was shown, which has no seek event), the link's measured speed and the kilobytes downloaded since the last |
| `perf` | frames (int), frame_ms (int), frame_p95 (int), scale (number?), dpr (number?), speed (number?), actual (number?) | every minute something was drawn while visible: frames drawn, their median and 95th-percentile time (ms), the render scale and pixel ratio, the speed asked for and the speed played or simulated at |
| `leave` | why (hidden | unload | bfcache), seconds (number), video (number?), position (int?), since (int), step (word?), mb (number?) | the page was hidden (another tab, the app left, the screen locked) or unloaded (closed, navigated away; bfcache: kept to come back to): seconds watched in all (wall-clock), video seconds played in all (missing in older events), the play head, seconds since the page opened, and before the first picture the load's step and the megabytes it had downloaded (a skirmish or an engine page, once started) |
| `back` | away (int) | the page was shown again after being hidden, or for the first time if it opened hidden, in a tab behind another (seconds away) |
| `view` | none | the replay has played for ten seconds (once per page load) |
| `stall` | kind (network | retrying | offline | held-frame | late-frame | question | file-wait), ms (int), held (int?), position (int), hidden (bool), shifts (int), script (path?), script_ms (int?), paused (int?), file (path?) | playback was held: waiting for data, retrying, offline, or a frame over a second (also while the page is hidden): held-frame if tasks held the main thread for most of it, else late-frame (waiting for the GPU or the browser, or a covered window); older events call both main-thread; question: the browser asked in it whether to leave the running game, and the time is the answer's (older events call it held-frame); file-wait: the game stood still for 200 ms or more while the engine waited for a file of the game (file), though the page may have gone on drawing. held: how long a long frame's tasks held the main thread (ms, less 50 for each task). hidden: the page was hidden when it began; shifts: how often the page was hidden or shown while it lasted. position: the play head, or a game's time. script, script_ms: a long frame's longest script, by its file, place and function (other: not ours), and its time; paused: how long scripts waited in a dialogue or for a synchronous request |
| `converted_open` | waited_s (int), estimate_s (int) | a replay converted on demand became ready while its page waited for it, and opens: the seconds since it was asked for, and how many it was told to take |
| `slow_link` | mbit (number), need_mbit (number), position (int) | the link is slower than the stream needs |
| `error` | kind (error | rejection | resource | device-lost | load | worker | engine), class (class?), message (text), stack (stack?), cause (text?), sig (sig), log (log?), state (loading | shown), step (word?), position (int?), since (int), arch (word?), build (word?), tag (word?), path (path?), host (word?), worker (word?) | an error, a refused promise, a resource that failed, a lost graphics device, a worker's error, or a failed load (a skirmish's engine that stopped with an error is one): its class, whole message, stack frames, causes and signature; the engine's last log lines for a load or engine failure; the page's state (loading, shown), the play head and seconds since the page opened, the engine build, and for a load that a file ended, the host it was asked of. Only the first of a signature and at most 10 a page load (3 a minute) are sent so; the rest are counted (error_repeat) |
| `file_retry` | what (script | part | style), outcome (recovered | gave_up), tries (int) | a file of the page's own did not load and was asked for again: the page's script (the page loaded again by itself or by the card's button), a part loaded when needed, a stylesheet. recovered: a later try brought it, gave_up: none did, and the page says so, or goes on without a stylesheet. tries: how many there were after the first. A script given up is told by the page itself, as old_browser is, once for each time the card is shown |
| `graphics` | with (webgpu | webgl2), webgpu (word), by (card | software | unknown), maker (word?), family (word?), layer (word?) | a page starts to draw a map or a replay: with which renderer, whether WebGPU was to be had and if not why, whether a graphics card draws or the processor (software), and roughly which: the card's maker and family, never its model, and what the browser reaches it through |
| `graphics_recovery` | outcome (recovered | gave_up), tries (int) | after a replay page lost its graphics (error, kind device-lost): recovered when the page that loaded again by itself or by the card's button shows its first picture, gave_up when the card is shown instead; tries: the automatic reloads of the last five minutes in this tab |
| `blocked` | what (web_analytics) | a script of another site the page adds did not load, most likely refused by a blocker (Cloudflare Web Analytics' beacon: its visit counts leave this visitor out); once per page load |
| `error_repeat` | sig (sig), kind (error | rejection | resource | device-lost | load | worker | engine), count (int), first (int), last (int) | errors not sent in full since the last batch (a repeat of a signature, or past the caps): how many, first and last seen (seconds since the page opened) |
| `zoom` | distance (int) | at the minute's end, if the camera's distance changed by a tenth since the last one |

## Interface actions

| Event | Fields | When |
| --- | --- | --- |
| `play` | none | playback is resumed |
| `pause` | none | playback is paused |
| `seek` | from (int), to (int), ms (int), via (timeline | keys | control | link | resume | auto) | a jump in time ended: from and to (seconds), how long until it was shown (ms), how it was asked for (timeline, keys, another control, a link's start, the place left last time, the page itself) |
| `speed` | speed (number) | the playback speed changed |
| `sound` | state (on | off) | the sound was turned on or off |
| `volume` | channel (master | effects), level (int) | a volume slider was set |
| `share` | via (bar | menu | card | waiting) | a link to a replay or moment was shared or copied |
| `fullscreen` | on (bool) | fullscreen was entered or left |
| `panel` | item (menu | minimap | players | unit | chat | events | info | connection | advanced | feedback | filters | share | submit), open (bool) | a panel, menu or dialogue was opened or closed |
| `follow` | slot (int) | a player's camera was followed, or the camera was freed (slot -1) |
| `fog` | team (int) | the fog of war changed: -1 off, else the team seen (counted from 0) |
| `player_row` | slot (int) | a player's row in the overview was opened |
| `select` | count (int) | units were selected (how many; none: cleared) |
| `graph` | metric (word) | the graph's measure was changed |
| `setting` | item (spoilers | rotate | orders | cursors | cursor_names | team_colours | keep_bar | resource_bars | frame_rate | overlay | renderer | quality | resolution | specular | voices | sound_rate | icon_size), value (word) | a setting was changed (which, and to what) |
| `chat` | action (line | sender | audience | search | now), length (int?) | the chat view was used (a line chosen, a player's or an audience's lines, a search: its length, jump to now) |
| `events` | action (tab | player | row | more | now | future), tab (word?) | the Events panel was used (a tab chosen, a player's events, a row pressed, more rows, jump to now, what comes shown or hidden) |
| `feedback` | step (open | send | close), kind (bug | request | none) | the feedback form was opened, sent or closed |
| `link` | item (word) | a link of the page was followed |
| `button` | item (word) | a minor button was pressed (copy information, retry, dismiss, restart) |

## Landing page

| Event | Fields | When |
| --- | --- | --- |
| `search` | length (int) | a search was entered (its length; the text is never sent) |
| `order` | order (word) | the list's order was chosen |
| `filter` | item (tag | size | length | since | engine | clear), value (word?), on (bool?) | a filter was chosen (a tag's name is not sent; a switch says on or off; clear: all cleared) |
| `replay_open` | replay (replay), via (card | play | link | next) | a replay was opened from the list, or as the next one from the end of another (via next) |
| `convert` | result (accepted | ready | tried | paused | unknown_replay | engine_version | too_short | too_long | queue_full | rate_limited | bar_unanswered | unavailable | failed) | a replay was submitted to be converted, and what the site answered: accepted (also when it was on its way already), ready, tried (it was tried before and cannot be converted), paused (the job takes no requests), or why not |
| `players_more` | none | a card's hidden players were shown |

## Skirmish

| Event | Fields | When |
| --- | --- | --- |
| `skirmish_start` | mode (local | online), map (word?), side (word?), ai (word), shape (word?), scenario (word?), arch (wasm32 | wasm64), build (word?) | a skirmish starts loading (the setup as chosen, the engine build; an online game has only the AI) |
| `skirmish_loaded` | ms (int), files_ms (int?), program_ms (int?), boot_ms (int?), archive_ms (int?), map_ms (int?), game_ms (int?), shown_ms (int?), ready_ms (int?), mb (int?), stored_mb (int?), ahead_mb (int?), snapshot (word?) | the game's first picture after its start is drawn: milliseconds since the page opened, the player's placing included; the load's parts in milliseconds, each from the one before (files: from the start's press, what was still to look up and download; program: the engine's program fetched and started; boot: the engine until it opens the archives; archive: the archives checked; map, game: loaded, the game until its first frame or, where the player places a start, until the map shows; shown: from a first frame until the map shows; ready: from then until a frame after the start is drawn, the player's placing included), a part the load did not go through left out; the megabytes downloaded and found stored, and ahead_mb, those of the downloaded that came while the setup card was still open (left out where nothing is fetched ahead); whether the game went on from a snapshot of its loaded state (used) or loaded because one could not be used (refused), was waited for in vain (gave_up), would have taken too long (too_far) or was of other games only (none_fits, on the first map), left out where there was none or none was tried |
| `engine_loaded` | ms (int), files_ms (int?), program_ms (int?), boot_ms (int?), archive_ms (int?), map_ms (int?), game_ms (int?), ready_ms (int?), mb (int?), stored_mb (int?) | an engine replay or a battle watched live has loaded: its first picture is drawn once the game runs. Milliseconds since the page opened, a hidden tab's time included (back tells it), and the load's parts and megabytes as in skirmish_loaded |
| `wasm32_retry` | why (memory | wrong_reads) | a skirmish that could not start on the 64-bit engine starts again by itself on the 32-bit one, on a new page load: for memory the browser would not give, or because the browser reads wrongly above 4 GiB (wrong_reads) |
| `skirmish_early_map` | ms (int) | the page shows a skirmish's map before the engine has loaded, and the player can choose a start (milliseconds since the page opened); a load without this event has only its loading screen |
| `skirmish_handed_over` | ms (int), placed (bool), ready (bool), taken (bool) | the map shown early gave way to the game's own picture (milliseconds since the page opened): whether the player had placed a start and pressed Ready by then, and whether the engine took them |
| `skirmish_progress` | seconds (int), desync (bool), memory_mb (int?) | every minute while a game runs (its game time so far; whether this client is out of sync; the engine's memory in MiB, by 64, once it runs) |
| `skirmish_first` | select_s (int?), order_s (int?), choose_s (int?), place_s (int?), built_s (int?), camera_s (int?), loss_s (int?), enemy_s (int?) | what a player has done or met so far in a game, each with the game's time in seconds at its first time, looked at once a second from the game's start; what is left out has not happened. Sent with a batch (each minute, as the page is hidden or left) when there is something new, and once with nothing: a game's last one holds all. select_s: units selected (with the pointer), order_s: an order given with the pointer other than to build (a factory's orders and a stop from BAR's menus are not seen), choose_s: a building chosen to be placed, place_s: one placed, built_s: a unit or building of theirs finished, camera_s: the camera moved by a tenth, loss_s: a unit of theirs gone (also taken, or a building site given up; the loss that ended the game may be missing), enemy_s: an enemy's unit in sight |
| `load_lost` | state (loading | shown), step (word?), seconds (int), hidden (bool), arch (wasm32 | wasm64) | a skirmish's tab died without a word while it loaded or ran (killed for lack of memory, a crash, a browser ended hard), told by the next page load of any page in this browser, at most 7 days later: whether it was loading or shown (as in error), the load's step (placing: the map shows and a start is chosen), the seconds since the load began at its last sign of life (one every 5 s, a minute in a hidden tab), whether its tab was hidden then, and the engine. Where the whole browser died, its storage may be up to a minute behind |
| `skirmish_end` | result (won | lost | ended), seconds (int) | the game ended: won, lost or stopped by the engine (its game time) |
| `desync` | position (int) | an engine replay went out of sync with the recorded game: its checksum of a frame is none of the players' (the game time of that frame, seconds); once per page load |
| `catch_up` | seconds (int) | the engine, rejoined into a running online game, has caught up (seconds it took) |

## BAR online

| Event | Fields | When |
| --- | --- | --- |
| `login` | ok (bool), kept (bool), reason (none | wrong_details | unverified | inactive | banned | too_many | full | denied_other | no_connection | timeout | page_error) | a login to BAR's lobby succeeded or was refused (kept: the remembered or tab's login was used), and why it failed (none when it did not) |
| `ping` | link (lobby | room | game), via (relay | own_relay | room), median_ms (int), p95_ms (int), max_ms (int), samples (int) | once a minute while a connection is open, its round trips in that minute: the lobby on BAR's server (PING to PONG), a room by link's socket (ping to pong), and an online game, a room game or a battle watched live (the engine's own ping of this client). via: the hosted relay, a relay of one's own, or the room's socket |
| `battle` | action (watch | join | spectate | play | rejoin), result (ready | failed | left), seconds (int) | a battle was entered (watching, joining a room as a player or spectator, a game against an AI, a rejoin): how it ended and how long it took |
| `quick_match` | shape (1v1), result (joined | merged | met | skirmish | cancelled | failed), waited_s (int) | a press of Quick match on the Open games page ended: a game started with someone (joined: in their waiting room, merged: our waiting room gave way to theirs, met: they came to ours), the skirmish link was followed, it was cancelled (also by leaving the page), or it failed; the seconds since the press |
| `disconnect` | kind (lobby | game) | the lobby's connection ended without a logout, or an online game's engine stopped |
| `sync_error` | position (int), frame (int), got (word), correct (word), role (watch | play), arch (word?), build (word?), game (text?), map (text?), log (log?) | the game server said our engine went out of sync in an online game: the game time of that frame (seconds), the frame, our checksum and the right one, watched or played, the engine, the game's version and map, and the engine's last log lines without chat and names; once per page load |
