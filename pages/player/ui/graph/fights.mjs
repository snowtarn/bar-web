// Where to go for the next fight worth watching: the fiercest moment of the next few minutes, so
// that a game's early raids count as well as the battle that ends it.

import { totalDamage } from "./model.mjs";

const FIGHT_SECONDS = 10; // a fight's strength is its damage over this long
const SKIP_SECONDS = 30; // the fight being watched is not the next one
const REACH_SECONDS = 180;
const LEAD_SECONDS = 5; // the view starts this long before the fight

function damageFrom(damage, bin, bins) {
  let sum = 0;
  for (let b = bin; b < Math.min(damage.length, bin + bins); b++) sum += damage[b];
  return sum;
}

// The bin the most damage follows, from `from` up to `to`; null where there is none.
function fiercestBin(damage, from, to, fightBins) {
  let best = null;
  let most = 0;
  for (let b = from; b < Math.min(damage.length, to); b++) {
    const sum = damageFrom(damage, b, fightBins);
    if (sum > most) {
      most = sum;
      best = b;
    }
  }
  return best;
}

// The frame to go to from `frame`, or null after the last fight.
export function fightAhead(stats, frame) {
  const { first, perSecond } = stats.frames;
  const binsIn = (seconds) => Math.max(1, Math.round((seconds * perSecond) / stats.binFrames));
  const damage = totalDamage(stats);
  const reach = binsIn(REACH_SECONDS);
  let from = Math.floor((frame - first) / stats.binFrames) + binsIn(SKIP_SECONDS);
  for (; from < damage.length; from += reach) {
    const bin = fiercestBin(damage, from, from + reach, binsIn(FIGHT_SECONDS));
    if (bin !== null)
      return Math.max(first, first + bin * stats.binFrames - LEAD_SECONDS * perSecond);
  }
  return null;
}
