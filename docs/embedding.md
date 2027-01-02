# The player on another website

Any website can show our replay player in a frame of its page and play a recording that it has
itself. The page hands the recording's files over one by one as the player asks for them, by
message: the player fetches nothing from that website and needs no access to it. Nothing of a page
runs inside the player either. A page says what it wants in messages, and draws what it adds over the
frame in its own HTML.

A whole game against the AI can be embedded too: [A skirmish on another website](#a-skirmish-on-another-website).

There is one player at one address, always the latest. The messages below stay as they are, so a page
that works today goes on working.

## The shortest way

```html
<div id="player" style="aspect-ratio: 16 / 9"></div>
<script type="module">
  import { mount } from "https://PLAYER-HOST/embed/embed.mjs";

  const player = mount(document.getElementById("player"), {
    recording: async (name) => {
      const response = await fetch(`/my-recordings/some-game/${name}`, { credentials: "include" });
      if (response.status === 404) return null; // the recording has no such file
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`); // asked for again
      return response.arrayBuffer();
    },
  });
</script>
```

`PLAYER-HOST` is the host that serves the player: `bar-embed.snowtarn.dev`, or your own build of this site. `embed.mjs` is one small file without dependencies:
it makes the frame, answers the player's questions and checks every message. It can be copied, but the
one from the host fits the player best.

`mount(element, options)` takes

| Option | What it is |
| --- | --- |
| `recording(name)` | gives a file's bytes as an `ArrayBuffer` (handed over, not copied), or `null` for one that is not there. A rejected promise is asked again after a pause |
| `off` | the parts of the interface to leave out, see below |
| `seconds`, `paused` | where to start, and whether to wait there |
| `on` | functions by the name of what the player says: `{ time: ({ seconds }) => …, ended: () => … }`. The state's topics among them are subscribed to |
| `title` | what the frame is called for those who cannot see it |
| `silentAfter` | milliseconds without an answer after which the frame is taken away, 60000 by default, 0 for never |

and gives an object with `send(name, fields)` for every message to the player, `frame`, and
`remove()`. A name or a value that is not as the tables below say is refused with an error.

## Two examples

Each is one HTML file that uses nothing but the messages below, and both run in our tests.

- [embedding/bars.html](embedding/bars.html) leaves our resource bars out and draws its own metal and energy
  bars of the followed player, and how the sides share the income.
- [embedding/events.html](embedding/events.html) has its own list of events, its marks on the timeline and a
  button in the player.

To try them, with the player on one address and the page on another:

```sh
cd tests/browser
node src/embed-example.ts --player https://PLAYER-HOST --recording FOLDER
```

## What the page needs

- The frame: `<iframe src="https://PLAYER-HOST/embed/replay" allow="fullscreen; autoplay">`.
  `fullscreen` is for the button, `autoplay` for the sound. `mount` sets both. No `sandbox`: with one,
  the player needs at least `allow-scripts allow-same-origin allow-popups`.
- A Content-Security-Policy of the page, where it has one: `frame-src https://PLAYER-HOST`, and
  `script-src https://PLAYER-HOST` for the module.
- A size. The interface fits itself to the frame as to a screen, from about 400 by 225 pixels on.

**The link stays.** The player has a small link to the site that makes it. It is not one of the parts,
and no message hides, moves or changes it. A page that shows the player keeps the link visible and
covers it with nothing of its own.

## The recording

A recording is a folder of files as `tools/replay` publishes it
([recorded-stream-7.md](recorded-stream-7.md)). The player asks for these names, each when it needs it:

| Name | What it is | If it is not there |
| --- | --- | --- |
| `manifest.json` | the index | the player says that the recording is missing |
| the files the index lists | `start.bin.br`, `chunks/…`, `worlds/…` | playback ends with an error |
| `assets.json` | the game's files a viewer needs | units stay simple shapes |
| `content/…` | a model, texture, sound or the map's heights, by the hash of what it holds | the unit stays a simple shape |
| `minimap.br` | the map's picture | the one in the map's file is taken, later |
| `phone-textures.json` | smaller textures for phones | the others are taken |
| `stats.json` | the graph, the chat and the marks | no graph and no chat |
| `cameras.json`, `cursors/index.json`, `cursors/…` | the players' cameras and cursors | none can be followed |

`content/` files come from our own store where it has them: a page is asked only for those it has not,
such as a model of a newer game version. A name under `content/` is always `pool/<2>/<30 hex>.gz` or
`sha256/<2>/<64 hex>.gz` or `.br`.

Files may be handed over as they are stored (Brotli or gzip) or unpacked: a `fetch` of a file served with
a `Content-Encoding` gives it unpacked. Brotli as it is stored is read only where the browser can
unpack it, so serving it with `Content-Encoding: br` is the sure way. Files are asked for whole, never in
ranges.

Limits: a file has 256 MB at most once it is unpacked, a JSON file 64 MB. A damaged recording ends in a card
that says so, and in an `error` message.

## The messages

A message is an object with a `type` and the fields of that type. `embed.mjs` sends and checks them. Without
it: wait for `ready`, answer each one with `open`, and answer every `file` with `bytes`.

Times are seconds from the recording's start. `player` is a player's number in the recording, `side` the
number of the team they play for, both from 0. A place is `x` and `z` on the ground, from the map's
north-west corner to the east and to the south, and `y` is the height. All three are in the game's own
unit, the elmo: a map of size 16 is 8192 elmos wide. `y` may always be left out, and the player may leave it
out too.

### Whom to believe

Any window can send a message to a page. The player hears only the page that frames it. `embed.mjs` hears
only its own frame, and a page that does without it has to check the same two things, the window and the
address:

```js
const PLAYER = "https://PLAYER-HOST";

addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow) return; // another window
  if (event.origin !== PLAYER) return; // the frame shows something else
  hear(event.data);
});

frame.contentWindow.postMessage({ type: "pause" }, PLAYER); // never "*"
```

Protocol 1. `?` may be left out or null. A list is given with the most entries it may have. A text has 200
characters at most. A message that is wrong is not obeyed, and answered with an `error` of the kind
`message`.

### To the player

| Message | Fields | What it does |
| --- | --- | --- |
| `open` | `protocol` whole, `off` words?, `state` words?, `seconds` number?, `paused` yes/no? | the answer to `ready`. `protocol` is 1 |
| `bytes` | `id` whole, `bytes` ArrayBuffer?, `failed` yes/no? | the answer to `file`. Without `bytes` the file is not there, with `failed` it is asked for again |
| `off` | `parts` words | exactly these parts are switched off from now on |
| `state` | `topics` words | exactly these topics are told from now on |
| `play`, `pause` | | |
| `seek` | `seconds` number | |
| `speed` | `speed` number, 0.25 to 32 | |
| `follow` | `player` whole?, `toggle` yes/no? | the camera of a player who has one. Null frees it. With `toggle` the same message again, or Escape, goes back to the fog and the camera of before, as with our own buttons |
| `fog` | `side` whole?, `toggle` yes/no? | the game as this side sees it. Null shows everything. `toggle` as with `follow`. Null with `toggle` switches the fog off, and on again as it was, or else to the side in view |
| `choose` | `player` whole? | opens a player's details in the list, and shows their resource bars. Null closes them |
| `camera` | `x`, `z` number, `y`, `distance`, `yaw`, `pitch` number? | looks at a place, and follows nobody |
| `quality` | `quality` text | `auto`, `low`, `medium`, `high` or `ultra` |
| `moment` | `id` text, `seconds` number, `x`, `y`, `z` number? | goes there as a press on a mark does: to five seconds before, and near the place if there is one. The same `id` again goes back to where the viewer was, and so does Escape |
| `timeline` | `groups` 12 × {`id`, `label` text, `icon` text?, `colour` colour?, `shape` text?}, `events` 2000 × {`id`, `group` text, `seconds` number, `label` text, `player` whole?, `x`, `y`, `z` number?} | the page's own marks on the timeline, in place of those before. A viewer can switch a group off |
| `buttons` | `buttons` 8 × {`id`, `label`, `icon`, `spot` text, `on` yes/no?} | the page's own buttons, in place of those before |
| `markers` | `markers` 200 × {`id` text, `label`, `icon` text?, `colour` colour?, `x`, `y`, `z` number?, `unit` whole?, `from`, `to`, `radius` number?} | the page's own markers in the picture, in place of those before |
| `ping` | `id` whole | answered with `pong` |

### From the player

| Message | Fields | When |
| --- | --- | --- |
| `ready` | `protocol` whole | the page is there. It comes again when the player had to load anew |
| `file` | `id` whole, `name` text | the player needs a file of the recording |
| `opened` | `seconds` number | the first picture is drawn. `seconds` is the length |
| `ended` | | the last moment is shown |
| `error` | `kind`, `text` text | the recording cannot be played, or a message was wrong (`message`) |
| `timelineClick` | `id` text | the viewer pressed one of the page's marks |
| `buttonClick` | `id` text | |
| `markerClick` | `id` text | |
| `pong` | `id` whole | |

And the state, for those who subscribed, at most four times a second and only when it changed:

| Topic | Fields |
| --- | --- |
| `time` | `seconds`, `length`, `speed` number, `paused`, `seeking`, `ended` yes/no, `firstFrame` whole?, `moment` text?, `winner` whole?. `firstFrame`: the game's own frame at second 0, of 30 a second. `moment`: the `id` of the moment gone to, until the viewer goes elsewhere. `winner`: the side that won, told only while the last moment is shown, and where `stats.json` says that all others were eliminated |
| `players` | `players` of {`player`, `side` whole, `name` text, `colour` colour, `out`, `camera` yes/no, `startName` text?, `ai` yes/no?}, `spectators` of {`name` text}. `camera`: can be followed. `startName`: what they were called when the game began, which one who has left keeps |
| `economy` | `players` of {`player`, `side` whole, `metal`, `metalStorage`, `metalIncome`, `metalExpense`, `energy`, `energyStorage`, `energyIncome`, `energyExpense` number, `units`, `killed`, `lost` whole?}, `seconds` number?, `outOrHidden` of the same. The rates are a second's, and `seconds` is the time the numbers are of. `units` (alive now), `killed` and `lost` are told of the `chosen` player alone. `outOrHidden`: the players who are out or whom the fog hides, and are not in `players`. Their expense is told like `units` |
| `game` | `wind` number?, `commanders` whole?, `sides` of {`side`, `commanders` whole}. `wind`: its speed as the game shows it, right to about 1, null where the recording does not have it. `commanders`: how many are alive, of each side and in all. Decoys are not counted |
| `view` | `player` whole? (who is followed), `side` whole? (whose fog), `x`, `z`, `distance`, `yaw`, `pitch` number, `quality` text, `spoilers` yes/no?, `chosen` whole?. `chosen`: the player whose details are open in the list. `spoilers`: the viewer wants to see what is still to come |
| `events` | `events` of {`seconds` number, `kind` text, `player`, `side` whole?, `x`, `y`, `z` number?}, the replay's own marks |

With a side's fog on, `players` in `economy` has that side's players alone: what the viewer chose not to
see should not be shown. Our own list of players still shows everybody's store and income, which is what
`outOrHidden` is for. `game` then has that side's commanders and how many there are in all, which the game
tells every player. What a page shows of its own is its own business.

### Parts

`timeline` (the graph, its marks and the line), `buttons` (the row under it, its menu), `players`,
`resources`, `minimap`, `unit` (the selected unit), `chat`, `events`, `captions` (chat over the picture),
`loading` (the loading screen), `end` (the card after the last moment), `names` (the players' names over their commanders), and `all` for the bare picture. The camera's mouse, touch and keys
work in any case.

### Marks and buttons

A mark is drawn in its group's colour, or its player's where the group has none, with the group's icon, or without one its `shape`: `triangle-down`, `chevron`, `arrow`, else a square. Marks
of a group that lie close together become one with a list. A press goes to five seconds before the mark and, if it
has a place, there.

A button's `spot` is `bar` (beside the chat's, 3 at most, the label is what it is called) or `menu` (in the
menu, with its label). `on` shows it as pressed or not. Icons: `flag`, `eye`, `camera`, `players`, `map`, `unit`, `chat`, `home`, `filter`,
`sort`, `ahead`, `share`, `sound`, `menu`, `close`, `up`, `down`, `left`, `right`.

### Markers in the picture

A marker stands at a place, or on a `unit` by its number in the recording for as long as the viewer can see
that unit. It is there `from` one moment `to` another, without them from the start or to the end, right after a
jump too. `radius` draws a circle on the ground round it, in elmos.

## How the messages may change

Names are only ever added: messages, fields that may be left out, parts, icons, topics. None is
renamed, removed or given another type while the protocol is 1, and a test holds the table. Both ends
ignore names they do not know, so a page written for an older player works with a newer one, and a
newer one with what it knows of an older one.

# A skirmish on another website

Any website can also show a whole game against the AI. The visitor first sees a picture with a Play button and
the size of the download. Nothing of the game is loaded before they press it.

## The iframe

```html
<iframe
  src="https://PLAYER-HOST/embed/skirmish"
  title="BAR skirmish"
  allow="cross-origin-isolated; fullscreen; autoplay"
  style="width: 100%; aspect-ratio: 16 / 9; border: 0"
></iframe>
```

`PLAYER-HOST` is the same as for the player. That is all it takes: no script, no account, always the latest version. `cross-origin-isolated` is for the
engine's threads, `fullscreen` for the button under the game, `autoplay` for the sound. No `sandbox`: with one, the
game needs at least `allow-scripts allow-same-origin allow-popups`. A page with a Content-Security-Policy
allows the frame by `frame-src https://PLAYER-HOST`.

**Size.** From about 1000 by 600 pixels the game plays well. In a smaller frame visitors want the full screen button.

**Download.** About 60 MB until the commander can be placed and about 100 MB after two minutes of play, measured with
the first map. Any other map adds its own size, 20 to 140 MB. A browser that keeps files for frames loads
them once. About 2 GB of memory is needed.

**The link stays.** The strip under the game has a small link to the site that makes it. No message hides,
moves or changes it. A page that shows the game keeps the link visible and covers it with nothing of its own.

**Keyboard.** The game hears keys only while the frame has the focus, which a click into it gives and a click
beside it takes. Escape leaves full screen. The game asks nobody to stay when the page is left.

## Which browsers play in the frame

The engine runs on threads, and browsers allow those only in a page that is isolated from others.

| Browser | In the frame |
| --- | --- |
| Chrome, Edge and others of their kind, from version 137, on Android from 146 | yes, with nothing but the iframe above |
| Firefox, Safari | only if **your page** sends the two headers below |
| a device with too little memory or without 3D graphics | no |

Where the game cannot run in the frame, the same picture is there, and Play opens the game on our own site in a new
tab. So the iframe alone is enough for everybody, and the headers are a choice:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

**These headers can break other things on your page.** With them the browser refuses every frame, picture and
script of another website that does not allow it in headers of its own: ads, embedded videos, maps, comments, and
sign-in windows. Do not add them to a page that has any of those. Either

1. give the skirmish **a page of its own** with the two headers and nothing else from elsewhere, or
2. leave the headers out: visitors with Firefox and Safari then get **the new tab**.

## With a script

The helper of the player has the skirmish too. It makes the iframe and checks the messages:

```html
<div id="game" style="aspect-ratio: 16 / 9"></div>
<script type="module">
  import { mountSkirmish } from "https://PLAYER-HOST/embed/embed.mjs";

  const game = mountSkirmish(document.getElementById("game"), {
    map: "pinewood",
    players: "1v1",
    difficulty: "easy",
    on: {
      started: () => console.log("the game runs"),
      ended: ({ won }) => console.log(won ? "won" : "not won"),
    },
  });
</script>
```

| Option | What it is |
| --- | --- |
| `map`, `players`, `difficulty` | the game to play, each may be left out. With any of them Play starts that game at once, without them the visitor sets one up |
| `off` | the parts to leave out, see below |
| `on` | functions by the name of what the game says. The state's topics among them are subscribed to |
| `title`, `silentAfter` | as for the player |

It gives an object with `send(name, fields)`, `frame` and `remove()`.

## The skirmish's messages

Without `embed.mjs`: answer each `ready` with `open`. It comes again with every new game, as the frame then
loads anew. [Whom to believe](#whom-to-believe) holds here too. Protocol 1, in the types of the player's messages.

### To the game

| Message | Fields | What it does |
| --- | --- | --- |
| `open` | `protocol` whole, `map`, `players`, `difficulty` text?, `off`, `state` words? | the answer to `ready`. `protocol` is 1. A game that cannot be played is answered with an `error`, and the visitor sets one up |
| `start` | | as if the visitor pressed Play, for a button of the page's own. After the end: the same game again. Where Play opens a new tab it is answered with an `error` of the kind `here`, since only a press may open one |
| `play`, `pause` | | |
| `speed` | `speed` number, 0.5 to 5 | |
| `camera` | `x`, `z` number, `y`, `distance`, `yaw`, `pitch` number? | looks at a place |
| `quality` | `quality` text | `low`, `medium`, `high` or `ultra` |
| `off` | `parts` words | exactly these parts are switched off from now on |
| `state` | `topics` words | exactly these topics are told from now on |
| `ping` | `id` whole | answered with `pong` |

Messages that need the game wait until it is there. None gives an order to a unit.

`players`: `1v1`, `2v2`, `1v3`, `8v8` or `ffa`, all others are AIs. `difficulty`: `beginner`, `easy`, `medium`,
`hard` or `expert`. `map`:
`hooked`, `faster-than-light`, `altair-crossing`, `sertaleina`, `pinewood`, `speedmetal`, `coast-to-coast`,
`great-divide`, `avalanche`, `lavender-bender`, `ravaged-remake`, `red-comet-remake`, `sertagatta`,
`wanderlust`, `comet-catcher`, `fallendell`, `ditched`, `tma20x`, `center-command`, `quicksilver-remake`,
`isidis-crack`, `eye-of-horus`, `silent-sea`, `tundra`, `crystallized-plains`, `argent-strata`, `aurelia`,
`canis-river`, `shore-to-shore`, `ice-scream`, `shallow-straits`, `full-metal-plate`, `barr`,
`gecko-isle-remake`, `all-that-glitters`, `starwatcher`, `hades-ponds`, `glacier-pass`, `glacial-gap`,
`archsimkats-valley`, `feast-of-hades`, `angel-crossing`, `koom-valley`, `into-battle-redux`,
`devils-postpiles`, `plains-and-passes`, `mare-oblivionis`, `death-valley`, `taldarim`, `supreme-isthmus`.
Not every map has room for every number of teams.

`parts`: `speed` (pause and speed), `minimap`, `fullscreen` (the button under the game), `loading` (the loading screen),
`end` (the card after the game), and `all`. The game's own panels always stay.

### From the game

| Message | Fields | When |
| --- | --- | --- |
| `ready` | `protocol` whole, `newTab` yes/no | the picture is there. `newTab`: the game cannot run in the frame, Play opens a new tab |
| `opened` | | the map is there and the commander can be placed |
| `started` | | the game's clock runs |
| `ended` | `won` yes/no? | the game is over. Null where the visitor left it |
| `error` | `kind`, `text` text | the game cannot be played, or a message was wrong (`message`) |
| `pong` | `id` whole | |

And the state, for those who subscribed, at most four times a second and only when it changed:

| Topic | Fields |
| --- | --- |
| `time` | `seconds`, `speed` number, `paused` yes/no |
| `economy` | `metal`, `metalStorage`, `metalIncome`, `metalExpense`, `energy`, `energyStorage`, `energyIncome`, `energyExpense` number: the player's own, the rates a second |
| `view` | `x`, `z`, `distance`, `yaw`, `pitch` number |

These names are only ever added to, as [the player's](#how-the-messages-may-change).
