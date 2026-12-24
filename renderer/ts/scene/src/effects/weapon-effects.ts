// Which effect each of BAR's weapons leaves in flight and whether it smokes, by the weapon's name. The
// interface carries neither, so the page brings a table made from BAR's unit files
// (pages/player/viewer/write-weapon-table.ts).

export interface WeaponEffect {
  /** The definition's cegtag, in lower case ("": none). */
  tag: string;
  /** Its smoketrail: whether the engine draws a trail of smoke behind it. */
  smokes: boolean;
}

/** By weapon name: the effect, and 1 when the weapon smokes. */
export type WeaponTable = Readonly<Record<string, readonly [tag: string, smokes: 0 | 1]>>;

const SCAVENGER = "_scav";

/** The weapon a copy's is made from: a scavenger's, or a decoy commander's. */
const original = (name: string): string =>
  name.replace(SCAVENGER, "").replace(/^(arm|cor|leg)decomlvl/, "$1comlvl");

/** What `table` says of the weapon `name`; undefined for one it does not know. */
export function weaponEffect(table: WeaponTable, name: string): WeaponEffect | undefined {
  const key = original(name);
  if (!Object.hasOwn(table, key)) return undefined;
  const [tag, smokes] = table[key] as WeaponTable[string];
  const purple = name.includes(SCAVENGER) && tag.includes("missiletrail");
  return { tag: purple ? `${tag}-purple` : tag, smokes: smokes === 1 };
}
