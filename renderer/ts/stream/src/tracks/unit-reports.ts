// The same inputs as the engine viewer's LuaUI reports, from changes in the details track.
// Only units with something to show stay in the map.
import type { UnitBar, UnitState } from "../../../scene/dist/index.js";
import { DetailsAnswer as A } from "../../../scene/dist/interface.js";
import type { DetailsFrame } from "./details-track.ts";

interface Sample {
  paralysis: number;
  shield: number;
  from: number;
  until: number;
}

export class UnitReports {
  private readonly active = new Map<number, Sample>();
  private latest: { states: UnitState[]; bars: UnitBar[] } | null = null;

  reset(): void {
    this.active.clear();
    this.latest = null;
  }

  apply(frame: DetailsFrame): void {
    for (const { id, bytes } of frame.units) {
      const row = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const maximum = row.getFloat32(A.maxHealth - A.status, true);
      const damage = row.getFloat32(A.paralyzeDamage - A.status, true);
      const paralysis = maximum > 0 ? damage / maximum : 0;
      const shield = row.getUint32(A.shieldPercent - A.status, true);
      const from = row.getInt32(A.reloadFrom - A.status, true);
      const until = row.getInt32(A.reloadUntil - A.status, true);
      if (paralysis > 0 || (shield > 0 && shield < 100) || (until > 0 && until > from)) {
        const old = this.active.get(id);
        if (
          old &&
          old.paralysis === paralysis &&
          old.shield === shield &&
          old.from === from &&
          old.until === until
        )
          continue;
        this.active.set(id, { paralysis, shield, from, until });
        this.latest = null;
      } else if (this.active.delete(id)) this.latest = null;
    }
    for (const id of frame.gone) if (this.active.delete(id)) this.latest = null;
  }

  current(): { states: UnitState[]; bars: UnitBar[] } {
    if (this.latest) return this.latest;
    const states: UnitState[] = [];
    const bars: UnitBar[] = [];
    for (const [id, { paralysis, shield, from, until }] of this.active) {
      if (paralysis > 0) states.push({ id, paralysis, cloaked: false });
      if (shield > 0 && shield < 100) bars.push({ id, bar: "shield", value: shield / 100 });
      if (until > 0 && until > from) bars.push({ id, bar: "reload", value: [from, until] });
    }
    this.latest = { states, bars };
    return this.latest;
  }
}
