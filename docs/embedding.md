# The player on another website

Any website can show our replay player in a frame of its page and play a recording that it has
itself. The page hands the recording's files over one by one as the player asks for them, by
message: the player fetches nothing from that website and needs no access to it. Nothing of a page
runs inside the player either. A page says what it wants in messages, and draws what it adds over the
frame in its own HTML.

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
| `follow` | `player` whole? | the camera of a player who has one. Null frees it |
| `fog` | `side` whole? | the game as this side sees it. Null shows everything |
| `camera` | `x`, `z` number, `y`, `distance`, `yaw`, `pitch` number? | looks at a place, and follows nobody |
| `quality` | `quality` text | `auto`, `low`, `medium`, `high` or `ultra` |
| `timeline` | `groups` 12 × {`id`, `label` text, `icon` text?, `colour` colour?}, `events` 2000 × {`id`, `group` text, `seconds` number, `label` text, `player` whole?, `x`, `y`, `z` number?} | the page's own marks on the timeline, in place of those before. A viewer can switch a group off |
| `buttons` | `buttons` 8 × {`id`, `label`, `icon`, `spot` text} | the page's own buttons, in place of those before |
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
| `time` | `seconds`, `length`, `speed` number, `paused`, `seeking`, `ended` yes/no |
| `players` | `players` of {`player`, `side` whole, `name` text, `colour` colour, `out`, `camera` yes/no}. `camera`: can be followed |
| `economy` | `players` of {`player`, `side` whole, `metal`, `metalStorage`, `metalIncome`, `metalExpense`, `energy`, `energyStorage`, `energyIncome`, `energyExpense` number}, the rates a second |
| `view` | `player` whole? (who is followed), `side` whole? (whose fog), `x`, `z`, `distance`, `yaw`, `pitch` number, `quality` text |
| `events` | `events` of {`seconds` number, `kind` text, `player`, `side` whole?, `x`, `y`, `z` number?}, the replay's own marks |

With a side's fog on, `economy` has that side's players alone: what the viewer chose not to see is not
told either. What a page shows of its own is its own business.

### Parts

`timeline` (the graph, its marks and the line), `buttons` (the row under it, its menu), `players`,
`resources`, `minimap`, `unit` (the selected unit), `chat`, `events`, `captions` (chat over the picture),
`loading` (the loading screen), `end` (the card after the last moment), and `all` for the bare picture. The camera's mouse, touch and keys
work in any case.

### Marks and buttons

A mark is drawn in its group's colour, or its player's where the group has none, with the group's icon. Marks
of a group that lie close together become one with a list. A press goes to five seconds before the mark and, if it
has a place, there.

A button's `spot` is `bar` (beside the chat's, 3 at most, the label is what it is called) or `menu` (in the
menu, with its label). Icons: `flag`, `eye`, `camera`, `players`, `map`, `unit`, `chat`, `home`, `filter`,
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
