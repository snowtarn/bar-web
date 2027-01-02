// For tests: a running game as the commands and topics see it (skirmish/skirmish.mjs).

const resource = (current) => ({ current, storage: 1000, income: 2.04, expense: 1 });

export function fakeRun() {
  const asked = { playback: [], lines: [], minimap: null };
  const viewer = {
    playback: { paused: false, wantedSpeed: 1 },
    setPlayback: (wanted) => asked.playback.push(wanted),
    mapSize: () => ({ width: 4096, height: 2048 }),
    camera: { target: [0, 0, 0], distance: 1000, yaw: 0, pitch: 1 },
    cameraMoved() {},
    teamStates: () => ({
      teams: [0, 1].map((team) => ({ team, metal: resource(500 + team), energy: resource(9) })),
    }),
  };
  const run = {
    viewer,
    team: 0,
    gameFrame: () => 95,
    hud: {
      minimap: {
        show: (on) => {
          asked.minimap = on;
        },
      },
    },
    channel: { action: (lines) => asked.lines.push(...lines) },
  };
  return { run, asked };
}
