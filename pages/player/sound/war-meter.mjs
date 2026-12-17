// BAR's war meter for replays, which picks peaceful or warlike music (BAR
// gui_advplayerslist_music_new.lua). It depends only on the past, so every second is computed at
// once and a seek needs nothing. The statistics count damage without overkill, as BAR does.

export const LEVELS = Object.freeze({ low: 1000 * 1.5, high: 32500 * 1.5 });
const DECAY = 0.04;
const QUIET_SECONDS = 40;

export function warMeterSeries(damage, levels = LEVELS) {
  const meter = new Float64Array(damage.length);
  let level = 0;
  let quiet = 0;
  for (let second = 0; second < damage.length; second++) {
    if (damage[second] > 1) {
      level = Math.ceil(level + damage[second]);
      quiet = 0;
    }
    if (level > 0) {
      level = Math.min(Math.floor(level * (1 - DECAY)), levels.high * 3);
      quiet++;
      if (quiet > QUIET_SECONDS) level = 0;
    }
    meter[second] = level;
  }
  return meter;
}

// From stats.json's damageTaken per ally team per one-second bin.
export function damagePerSecond(stats) {
  const series = stats?.damageTaken ?? [];
  const seconds = Math.max(0, ...series.map((s) => s.length));
  const sum = new Float64Array(seconds);
  for (const s of series) for (let i = 0; i < s.length; i++) sum[i] += s[i] ?? 0;
  return sum;
}
