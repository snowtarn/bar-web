// A demo of the loading screen (index.html): a scripted load, on a made-up clock, fed
// to the real loading model and screen. ?at=STEP stops it in that step (default engine-archive);
// ?page=viewer|skirmish picks the heading; ?error=1 fails it there; ?room=1 adds a made-up
// room's people and chat (load-room.mjs). Not part of the site's pages.

import { createLoading } from "../../../../pages/player/replay/loading.mjs";
import { headingOfSetup } from "../../../../pages/player/skirmish/load-heading.mjs";
import { FIXED_SETUP } from "../../../../pages/player/skirmish/setup.mjs";
import { mountLoadRoom } from "../../../../pages/player/ui/load-room.mjs";
import { mountLoadScreen } from "../../../../pages/player/ui/load-screen.mjs";
import { headingOfReplay } from "../../../../pages/player/viewer/load-heading.mjs";

const MIB = 1024 * 1024;
const SECOND = 1000;
const PLAN = { lazy: true, files: 1200, poolFiles: 17000, bytes: 145e6, backgroundBytes: 93e6 };
const ORDER = [
  "resolve",
  "download",
  "content",
  "mount",
  "load-engine",
  "engine",
  "engine-archive",
];
const ENGINE_LOG = [
  "[PreGame::AddMapArchivesToVFS] Pinewood_Derby_V1.sd7",
  '[LoadScreen::SetLoadMessage] text="Parsing Map Information"',
  '[LoadScreen::SetLoadMessage] text="Loading Map (Pinewood Derby)"',
  '[LoadScreen::SetLoadMessage] text="Loading Game (Beyond All Reason test-32334-bd9d324)"',
];
const STEP_FOR = { "engine-map": 2, "engine-game": 3 };

const REPLAY = {
  map: { name: "Supreme Isthmus v2.1" },
  teams: [
    ["Zeta", "Kuro", "Mellow", "Arkady"],
    ["Quill", "Brandt", "Okoye", "Tamsin"],
  ],
};

function headingFor(page) {
  return page === "viewer" ? headingOfReplay(REPLAY) : headingOfSetup(FIXED_SETUP);
}

// The messages the load has had when it is in `step`, with the made-up time each came at.
function script(step) {
  const messages = [];
  const upTo = ORDER.indexOf(step);
  ORDER.slice(0, Math.max(upTo, 0) + 1).forEach((phase, i) => {
    messages.push({ phase, at: i * 2 * SECOND });
  });
  messages.push({ at: 1 * SECOND, plan: PLAN });
  if (step === "download") {
    const progress = {
      phase: "download",
      batch: 1,
      files: 120,
      plannedFiles: 100,
      plannedBytes: 47 * MIB,
      reusedFiles: 20,
      reusedBytes: 40 * MIB,
      downloadedFiles: 52,
      downloadedBytes: 31 * MIB,
      retries: 0,
    };
    messages.push({
      at: 1 * SECOND,
      progress: { ...progress, downloadedFiles: 0, receivedBytes: 0 },
    });
    messages.push({ at: 3 * SECOND, progress: { ...progress, receivedBytes: 38 * MIB } });
  }
  if (step in STEP_FOR)
    messages.push({ at: 16 * SECOND, log: ENGINE_LOG.slice(0, STEP_FOR[step] + 1) });
  return messages;
}

export function loadDemo(parent, params) {
  const step = params.get("at") ?? "engine-archive";
  const clock = { now: 0 };
  const screen = mountLoadScreen(parent, headingFor(params.get("page")));
  const loading = createLoading({
    clock: () => clock.now,
    log: () => {},
    show: (_text, snapshot) => screen.update(snapshot, loading.history()),
    memory: { last: () => 48 * SECOND, keep: () => {} }, // a made-up last load on this device
  });
  for (const { at, ...message } of script(step)) {
    clock.now = at;
    loading.receive(message);
  }
  if (params.get("error"))
    loading.receive({
      error: "HTTP 404 for maps/pinewood_derby_v1.sd7",
      file: "maps/pinewood_derby_v1.sd7",
      reason: "missing",
    });
  clock.now += 24 * SECOND;
  loading.receive({});
  loading.stop();
  if (params.get("room")) mountLoadRoom(screen.slot, demoLobby());
  return { step };
}

// A room's game of two players, an AI and a watcher, loading, that keeps what is said.
function demoLobby() {
  const lines = [
    { n: 1, user: "", text: "Amy joined", ex: true },
    { n: 2, user: "Amy", text: "gl hf", ex: false },
  ];
  const members = [
    { name: "Tobias", kind: "player", ready: true, loading: 55 },
    { name: "Amy", kind: "player", ready: true, loading: 20 },
    { name: "BARb", kind: "ai" },
    { name: "Bo", kind: "spectator" },
  ];
  return {
    room: (since = 0) => ({
      me: "Tobias",
      running: true,
      members,
      lines: lines.filter((l) => l.n > since),
      said: lines.length,
    }),
    say: (text) => lines.push({ n: lines.length + 1, user: "Tobias", text, ex: false }),
  };
}
