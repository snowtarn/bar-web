// For tests: a protocol's table now against the one that websites began to rely on.

import assert from "node:assert/strict";

/** Every message, field and type of `then` is in `now` as it was. */
export function stillThere(then, now, place) {
  for (const [name, type] of Object.entries(then)) {
    const at = `${place}.${name}`;
    assert.ok(Object.hasOwn(now, name), `${at} is gone`);
    if (Array.isArray(type)) {
      assert.ok(now[name][1] >= type[1], `${at} takes fewer entries`);
      stillThere(type[0], now[name][0], at);
    } else if (typeof type === "object") stillThere(type, now[name], at);
    else assert.equal(now[name], type, at);
  }
}
