// One person's Quick match on the Open games page: joins a waiting room or hosts a listed one,
// moves to another waiting room by the rules of quick-match.mjs, and starts by itself once two
// are in. The rooms are those of link-lobby.mjs.
//   idle -> searching -> joining (their room) or waiting (ours) -> starting -> playing -> idle

import { roomToJoin, roomToMoveTo, SHAPE } from "./quick-match.mjs";
import { mine } from "./room-model.mjs";

export const START_MS = 5000;
const TICK_MS = 500;
const LOOK_MS = 5000; // between looks at the list while our room waits
const JOIN_LIMIT_MS = 10_000; // for a room to take us, and past the countdown for it to start
const SUGGEST_MS = 60_000;
export const LIST_FULL =
  "The list is full, so others cannot see your game yet. The search goes on.";

const timers = {
  now: () => performance.now(),
  every: (fn, ms) => setInterval(fn, ms),
  stopEvery: (timer) => clearInterval(timer),
  later: (fn, ms) => setTimeout(fn, ms),
  stopLater: (timer) => clearTimeout(timer),
};

export class QuickMatch {
  #env;
  #phase = "idle";
  #turn = 0; // counts the phases, so an answer that comes late is dropped
  #problem = null;
  #room = null; // {id, lobby, hosting, result}, our own also after its game until the next press
  #skipped = new Set();
  #pressedAt = 0;
  #deadline = 0; // the joined room's
  #startsAt = 0;
  #lookAt = 0;
  #ticking = null;
  #starting = null;
  #told = true;

  // env: kind, newId(), listRooms(), host({id, ...}) and join({id, ...}) each giving a lobby,
  // openGame(started, room), closeGame(), checkStart(), onChange(), tell(result, seconds)
  constructor(env) {
    this.#env = { ...timers, ...env };
  }

  get roomId() {
    return this.#room?.id ?? null;
  }

  // The map of the room we are in, null before we know it.
  get map() {
    return this.#room?.lobby.room()?.map ?? null;
  }

  get busy() {
    return this.#phase !== "idle";
  }

  view() {
    const looking = ["searching", "joining", "waiting"].includes(this.#phase);
    const waited = this.busy ? this.#env.now() - this.#pressedAt : 0;
    const left = Math.max(0, this.#startsAt - this.#env.now());
    return {
      phase: looking ? "looking" : this.#phase,
      waited: Math.floor(waited / 1000),
      startsIn: Math.ceil(left / 1000),
      other: this.#phase === "starting" ? this.#other()?.name : null,
      suggest: looking && waited >= SUGGEST_MS,
      problem: this.#problem ?? (looking && this.#room?.lobby.listFull?.() ? LIST_FULL : null),
    };
  }

  async press() {
    if (this.busy) return;
    this.#leave();
    this.#skipped.clear();
    this.#problem = null;
    this.#told = false;
    this.#pressedAt = this.#env.now();
    this.#ticking = this.#env.every(() => this.#tick(), TICK_MS);
    await this.#search();
  }

  // Ends the wait, `result` being cancelled or skirmish. A running game goes on.
  cancel(result = "cancelled") {
    if (!this.busy || this.#phase === "playing") return;
    this.#tell(result);
    this.#stop();
  }

  // The game's frame closed. The host's room stays for the other player's last screen.
  back() {
    if (this.#phase !== "playing") return;
    const { lobby, hosting } = this.#room;
    if (hosting) lobby.ended();
    this.#stop({ keepRoom: hosting });
  }

  #enter(phase) {
    this.#phase = phase;
    this.#turn++;
    this.#env.onChange();
    return this.#turn;
  }

  async #search() {
    const turn = this.#enter("searching");
    if (!(await this.#mayStart(turn))) return;
    const rooms = await this.#env.listRooms();
    if (turn !== this.#turn) return;
    const room = roomToJoin(rooms, this.#env.kind, this.#skipped);
    if (room) this.#join(room.id, "joined");
    else this.#host();
  }

  // Asked before each room, not only at the press: the site may have a new release since, and a
  // page of the old one cannot play in a newer page's room.
  async #mayStart(turn) {
    const refusal = await this.#env.checkStart();
    if (turn !== this.#turn) return false;
    if (refusal) this.#fail(refusal);
    return !refusal;
  }

  #host() {
    const id = this.#env.newId();
    const lobby = this.#env.host(this.#side(id, () => this.#hosted()));
    this.#room = { id, lobby, hosting: true, result: "met" };
    this.#lookAt = this.#env.now() + LOOK_MS;
    this.#enter("waiting");
    this.#room.lobby.setListed(true);
  }

  #join(id, result) {
    this.#leave();
    this.#deadline = this.#env.now() + JOIN_LIMIT_MS;
    const lobby = this.#env.join(this.#side(id, () => this.#joined()));
    this.#room = { id, lobby, hosting: false, result };
    this.#enter("joining");
  }

  // The lobby's callbacks, dropped once we are in another room.
  #side(id, onChange) {
    const ours = (fn) => (value) => this.#room?.id === id && fn(value);
    return {
      id,
      onChange: ours(onChange),
      onStart: ours((started) => this.#play(started)),
      onClosed: ours((reason) => this.#closed(reason)),
    };
  }

  #other() {
    const room = this.#room?.lobby.room();
    return room?.members.find((m) => m.kind === "player" && m.name !== room.me) ?? null;
  }

  // Our room changed: someone came, or went during the countdown.
  #hosted() {
    const { lobby } = this.#room;
    const met = this.#other() !== null;
    if (this.#phase === "waiting" && met) {
      this.#countDown();
      // a timer of its own: a hidden page's repeating ones may run once a minute
      this.#starting = this.#env.later(() => this.#start(), START_MS);
      lobby.setStarting(true);
    } else if (this.#phase === "starting" && !met) {
      this.#env.stopLater(this.#starting);
      this.#enter("waiting");
      lobby.setStarting(false);
    }
  }

  // The room we joined changed. One that is full lets us only watch.
  #joined() {
    const room = this.#room.lobby.room();
    const me = room && mine(room);
    if (!me || !["joining", "starting"].includes(this.#phase)) return;
    const late = this.#phase === "joining" && room.running;
    if (me.kind !== "player" || late) return this.#searchOn();
    if (this.#phase === "joining" && room.starting) this.#countDown();
  }

  #countDown() {
    this.#startsAt = this.#env.now() + START_MS;
    this.#deadline = this.#startsAt + JOIN_LIMIT_MS;
    this.#enter("starting");
  }

  async #start() {
    const turn = this.#turn;
    try {
      await this.#room.lobby.start();
    } catch (error) {
      if (turn === this.#turn) this.#fail(error.message);
    }
  }

  #play(started) {
    this.#env.stopEvery(this.#ticking);
    this.#enter("playing");
    this.#tell(this.#room.result);
    this.#env.openGame(started, this.#room);
  }

  #closed(reason) {
    if (this.#phase === "playing") {
      this.#env.closeGame();
      this.#stop({ problem: reason });
    } else if (!this.busy) this.#room = null;
    else if (this.#room.hosting) this.#fail(reason);
    else this.#searchOn();
  }

  // The room did not take us or closed: it is not asked again, and the search goes on.
  #searchOn() {
    this.#skipped.add(this.#room.id);
    this.#leave();
    this.#search();
  }

  #tick() {
    const now = this.#env.now();
    if (this.#phase === "waiting" && now >= this.#lookAt) this.#look();
    else if (this.#room?.hosting === false && now > this.#deadline) this.#searchOn();
    this.#env.onChange();
  }

  async #look() {
    const turn = this.#turn;
    this.#lookAt = this.#env.now() + LOOK_MS;
    const rooms = await this.#env.listRooms();
    if (turn !== this.#turn) return;
    const room = roomToMoveTo(rooms, { id: this.#room.id, kind: this.#env.kind }, this.#skipped);
    if (room && (await this.#mayStart(turn))) this.#join(room.id, "merged");
  }

  #leave() {
    const room = this.#room;
    this.#room = null;
    room?.lobby.leave();
  }

  #fail(problem) {
    this.#tell("failed");
    this.#stop({ problem });
  }

  #stop({ problem = null, keepRoom = false } = {}) {
    this.#env.stopEvery(this.#ticking);
    this.#env.stopLater(this.#starting);
    if (!keepRoom) this.#leave();
    this.#problem = problem;
    this.#enter("idle");
  }

  // Once for each press.
  #tell(result) {
    if (this.#told) return;
    this.#told = true;
    const seconds = Math.round((this.#env.now() - this.#pressedAt) / 1000);
    this.#env.tell({ shape: SHAPE, result, waited_s: seconds });
  }
}
