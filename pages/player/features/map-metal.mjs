// The map's metal, handed from the SMF reader to the metal spots feature, which may start before
// or after. Null without a mapinfo.lua: the engine's default extractor radius of 500 fits no BAR
// map, so a guess would draw rings far too large and values far too small.

import { metalInfoOf } from "./metal-model.mjs";

export function createMapMetal() {
  let settle;
  const promise = new Promise((resolve) => {
    settle = resolve;
  });
  return {
    promise,
    provide(smf, mapinfoBytes) {
      if (!mapinfoBytes) return settle(null);
      const text = new TextDecoder().decode(mapinfoBytes);
      const size = { map: smf.metalMap, width: smf.width / 2, height: smf.height / 2 };
      settle({ size, ...metalInfoOf(text) });
    },
  };
}
