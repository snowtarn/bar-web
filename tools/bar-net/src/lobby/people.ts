// What the lobby says of the users, for a room's player list: their country (ADDUSER), rank and
// state (CLIENTSTATUS), and the skill the autohost gives each player of a room (SETSCRIPTTAGS:
// "game/players/<name in lower case>/skill=<format>", as BAR's lobby reads them).

import { type Line, parseClientStatus, parseUser } from "./protocol.ts";

export interface Person {
  country: string; // two letters, "??" when the lobby does not know
  rank: number; // 1 to 8
  away: boolean;
  inGame: boolean;
  skill?: Skill;
}

export interface Skill {
  value: number;
  // Where the number comes from: the lobby's rank only ("(6)"), a rating that is out of date
  // ("#6.34#"), or a rating ("6.34", "[6.34]").
  origin: "rating" | "stale" | "rank";
}

const UNKNOWN: Person = { country: "??", rank: 1, away: false, inGame: false };

// A skill as the lobby writes it: 6.34, #6.34#, [6.34], [#6.34#], (6).
export function parseSkill(text: string): Skill | undefined {
  const match = /^(\(?)\[?(#?)(-?\d+\.?\d*)/.exec(text);
  if (!match) return undefined;
  const origin = match[1] === "(" ? "rank" : match[2] === "#" ? "stale" : "rating";
  return { value: Number(match[3]), origin };
}

// The skill tags of one SETSCRIPTTAGS line: user (lower case) to skill.
export function skillTags(args: string): Map<string, Skill> {
  const skills = new Map<string, Skill>();
  for (const tag of args.split("\t")) {
    const match = /^game\/players\/(.+)\/skill=(.+)$/.exec(tag);
    const skill = match && parseSkill(match[2]);
    if (match && skill) skills.set(match[1], skill);
  }
  return skills;
}

export class People {
  readonly #people = new Map<string, Person>();
  readonly #skills = new Map<string, Skill>(); // by lower case name

  apply(line: Line): void {
    if (line.command === "ADDUSER") {
      const { name, country } = parseUser(line.args);
      this.#people.set(name, { ...this.get(name), country });
    } else if (line.command === "CLIENTSTATUS") {
      const { user, inGame, away, rank } = parseClientStatus(line.args);
      this.#people.set(user, { ...this.get(user), inGame, away, rank });
    } else if (line.command === "REMOVEUSER") {
      this.#people.delete(line.args.trim());
    } else if (line.command === "SETSCRIPTTAGS") {
      for (const [name, skill] of skillTags(line.args)) this.#skills.set(name, skill);
    }
  }

  get(name: string): Person {
    const known = this.#people.get(name);
    const skill = this.#skills.get(name.toLowerCase());
    return { ...UNKNOWN, ...known, ...(skill ? { skill } : {}) };
  }
}
