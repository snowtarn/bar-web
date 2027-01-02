// What the player has told the Events panel of the game, in the events file's terms: the game's own
// frames, and teams, which the player calls players.

const PER_SECOND = 30;
const NOBODYS = "#ccc";

export class Game {
  #told = {
    time: { seconds: 0, firstFrame: 0, moment: null },
    players: { players: [] },
    view: { spoilers: false },
  };

  /** A topic's message. */
  hear(topic, fields) {
    this.#told[topic] = fields;
  }

  get frame() {
    const { seconds, firstFrame } = this.#told.time;
    return firstFrame + Math.round(seconds * PER_SECOND);
  }

  /** The recording's time at `frame`. */
  secondsOf(frame) {
    return (frame - this.#told.time.firstFrame) / PER_SECOND;
  }

  get moment() {
    return this.#told.time.moment;
  }

  get spoilers() {
    return this.#told.view.spoilers;
  }

  /** Another list whenever something of it has changed. */
  get players() {
    return this.#told.players.players;
  }

  #player(team) {
    return this.players.find((p) => p.player === team);
  }

  // A player who has left keeps the name they started with.
  names = {
    teamName: (team) => {
      const player = this.#player(team);
      return player?.startName ?? player?.name ?? `Player ${team + 1}`;
    },
    teamColour: (team) => this.#player(team)?.colour ?? NOBODYS,
    allyOf: (team) => this.#player(team)?.side,
    allyName: (side) => `Team ${side + 1}`,
  };

  /** Each team with its name and side, by side. */
  teams() {
    return [...this.players]
      .sort((a, b) => a.side - b.side || a.player - b.player)
      .map(({ player, side }) => ({ team: player, name: this.names.teamName(player), side }));
  }
}
