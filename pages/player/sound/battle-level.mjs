// BAR turns its battle sounds down in large fights (snd_battle_volume_controller.lua): every hit
// on a unit in view takes a little of their volume, down to 40 %, and it comes back over about
// half a minute. The page is told of no hits, so each explosion of a weapon in view counts as one.

import { RenderInterface as RI } from "../../../renderer/ts/scene/dist/index.js";
import { EVENT_WORDS, WORD } from "./sound-events.mjs";

export const LOWEST = 0.4;
const PER_HIT = 0.9995;
const RECOVERY = 0.1; // of what is missing, per second

export class BattleLevel {
  constructor() {
    this.value = 1; // a factor of the battle channel's volume
  }

  hit(damage) {
    const times = 1 + (damage > 1000) + (damage > 10_000) + (damage > 100_000);
    this.value = Math.max(LOWEST, this.value * PER_HIT ** times);
  }

  recover(seconds) {
    this.value = 1 - (1 - this.value) * Math.exp(-RECOVERY * seconds);
  }

  reset() {
    this.value = 1;
  }

  // The explosions of a read of the event ring. inView(position) must not keep the position.
  takeEvents(copy, epoch, weaponDefs, inView) {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_WORDS;
      const packed = copy.words[at + WORD.typeKindSound];
      if ((packed & 0xff) !== RI.EventType.Explosion || copy.words[at + WORD.epoch] !== epoch)
        continue;
      const weapon = weaponDefs[packed >>> 16]; // none for debris
      if (hurts(weapon) && inView(positionOf(copy, at))) this.hit(weapon.damage);
    }
  }
}

const hurts = (weapon) => weapon?.present && !weapon.harmless && !weapon.paralyser;

const position = [0, 0, 0]; // no garbage per explosion

function positionOf({ floats }, at) {
  for (let axis = 0; axis < 3; axis++) position[axis] = floats[at + WORD.position + axis];
  return position;
}
