// The phone's resource bar as data, and the sliders' lines back to the data source.

const THOUSAND = 1000;

// "12.3k" from 10000 up.
export function short(value) {
  const n = Math.round(value);
  if (Math.abs(n) < 10 * THOUSAND) return `${n}`;
  return `${(n / THOUSAND).toFixed(Math.abs(n) < 100 * THOUSAND ? 1 : 0)}k`;
}

export function net(income, expense) {
  const n = Math.round(income - expense);
  return n > 0 ? `+${n}` : `${n}`;
}

export function cellOf(stock) {
  if (!stock) return { text: "-", max: "", net: "", fill: 0, share: 1, low: false, losing: false };
  const fill = stock.stor > 0 ? Math.min(1, stock.cur / stock.stor) : 0;
  const delta = stock.income - stock.expense;
  return {
    text: short(stock.cur),
    max: `/ ${short(stock.stor)}`,
    net: net(stock.income, stock.expense),
    fill,
    share: stock.share ?? 1,
    low: fill < 0.1,
    losing: delta < 0,
  };
}

export const barOf = (resources) => ({
  metal: cellOf(resources?.metal),
  energy: cellOf(resources?.energy),
  conv: resources?.conv ?? null,
});

// "Wind 7 (0 to 20) · Tidal 15", empty on a map without them.
export function weatherLine({ wind, tidal } = {}) {
  const parts = [];
  if (wind && typeof wind.now === "number")
    parts.push(`Wind ${Math.round(wind.now)} (${Math.round(wind.min)} to ${Math.round(wind.max)})`);
  if (typeof tidal === "number" && tidal > 0) parts.push(`Tidal ${Math.round(tidal)}`);
  return parts.join(" · ");
}

// The converter threshold range BAR's top bar allows, in percent.
export const CONV_MIN = 12;
export const CONV_MAX = 88;

export function sliderLine(which, percent) {
  if (which === "conv")
    return `setconv ${Math.max(CONV_MIN, Math.min(CONV_MAX, Math.round(percent)))}`;
  return `setshare ${which} ${(Math.max(0, Math.min(100, percent)) / 100).toFixed(2)}`;
}
