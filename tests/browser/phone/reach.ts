// The layout check: every control on screen can be
// reached. sampleControls runs in the page and looks, at five points of each
// control, which element the browser would give a tap there; verdict decides
// from those samples, in Node, what is wrong:
//   covered:  no point reaches it, and what covers it cannot be closed
//   off-screen: it lies outside the window (and not inside a panel that scrolls)
//   small:    a touch target under the minimum size
// A control covered by a panel that has a reachable button to close it is fine
// (overlap is allowed where it is sensible).

export interface ControlSample {
  name: string;
  rect: { x: number; y: number; width: number; height: number };
  hits: boolean[]; // per sampled point: the tap reaches the control
  coveredBy: string | null; // the closable panel covering it, if any
  scrolls: boolean; // inside a panel that scrolls (out of view is fine)
  inWindow: boolean;
  touchTarget: boolean; // must meet the touch size
  compact?: boolean; // inside a dense view (rows, handles): its smaller minimum
}

export interface Problem {
  name: string;
  problem: "covered" | "off-screen" | "small";
  detail: string;
}

// Which overlay a covering element belongs to, and the button that closes it.
// Each view's handle lies in the view itself.
export const CLOSERS: Record<string, string> = {
  "#bar-menu": "#bar .gear",
  "#minimap": "#minimap-handle",
  "#players": "#players .handle",
  "#info": "#unit-handle",
  "#chat": "#chat .handle",
};

// Controls inside the dense views (the player overview's rows, the
// views' handles) are smaller on purpose, to stay always shown: they must
// still be COMPACT_TOUCH px on a touch screen.
export const COMPACT_TOUCH = 26;

export function verdict(
  samples: ControlSample[],
  minTouch: number,
  minCompact = Math.min(minTouch, COMPACT_TOUCH),
): Problem[] {
  const reachable = new Set(samples.filter((s) => s.hits.some(Boolean)).map((s) => s.name));
  const problems: Problem[] = [];
  for (const s of samples) {
    if (!s.inWindow && !s.scrolls) {
      problems.push({ name: s.name, problem: "off-screen", detail: JSON.stringify(s.rect) });
      continue;
    }
    const covered = s.inWindow && !s.hits.some(Boolean);
    const closable = s.coveredBy !== null && reachable.has(CLOSERS[s.coveredBy] ?? "");
    if (covered && !closable && !s.scrolls)
      problems.push({
        name: s.name,
        problem: "covered",
        detail: s.coveredBy ?? "by something that cannot be closed",
      });
    const short = Math.min(s.rect.width, s.rect.height);
    if (s.touchTarget && short < (s.compact ? minCompact : minTouch))
      problems.push({
        name: s.name,
        problem: "small",
        detail: `${Math.round(s.rect.width)}x${Math.round(s.rect.height)}`,
      });
  }
  return problems;
}

// Runs in the page (serialised by Playwright: no imports, no outside names).
export function sampleControls(closers: Record<string, string>): ControlSample[] {
  const SELECTOR =
    "button:not([disabled]), select:not([disabled]), input, a[href], #bar .track, #minimap, #players .player, #chat li";
  const name = (e: Element): string => {
    for (const closer of Object.values(closers)) if (e.matches(closer)) return closer;
    const id = e.id ? `#${e.id}` : "";
    const cls = e.getAttribute("class")
      ? `.${e.getAttribute("class")?.trim().split(/\s+/).join(".")}`
      : "";
    const panel = e.getAttribute("data-panel")
      ? `[data-panel="${e.getAttribute("data-panel")}"]`
      : "";
    const text = (e.textContent ?? "").trim().slice(0, 20);
    const parent = e.closest("[id]");
    return `${parent && parent !== e ? `#${parent.id} ` : ""}${e.tagName.toLowerCase()}${id}${cls}${panel} "${text}"`;
  };
  const shown = (e: Element): boolean => {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    for (let a: Element | null = e; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0)
        return false;
    }
    return true;
  };
  const scroller = (e: Element): Element | null => {
    for (let a = e.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (/(auto|scroll)/.test(s.overflowY) && a.scrollHeight > a.clientHeight) return a;
    }
    return null;
  };
  const out: ControlSample[] = [];
  const [W, H] = [innerWidth, innerHeight];
  for (const e of document.querySelectorAll(SELECTOR)) {
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect();
    const box = scroller(e);
    const clip = box ? box.getBoundingClientRect() : { left: 0, top: 0, right: W, bottom: H };
    const visible =
      r.right > clip.left && r.left < clip.right && r.bottom > clip.top && r.top < clip.bottom;
    const inset = 3;
    const points: [number, number][] = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + inset, r.top + inset],
      [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset],
      [r.right - inset, r.bottom - inset],
    ];
    let coveredBy: string | null = null;
    const hits = points.map(([x, y]) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === e || e.contains(hit))) return true;
      for (const overlay of Object.keys(closers))
        if (hit?.closest(overlay) && !e.closest(overlay)) coveredBy = overlay;
      return false;
    });
    out.push({
      name: name(e),
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      hits,
      coveredBy,
      scrolls: box !== null && !visible,
      inWindow: r.right > 0 && r.left < W && r.bottom > 0 && r.top < H,
      touchTarget: !e.matches("#players .ally-head"),
      compact: e.closest(".view, #bar .graph-label") !== null || e.matches(".handle, #bar .marker"),
    });
  }
  return out;
}
