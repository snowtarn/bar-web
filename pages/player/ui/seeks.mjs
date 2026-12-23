// A seek chosen by a control, by the toggle rule: the same control again, or Escape, goes back.

import { fightAhead } from "./graph/fights.mjs";

export function seekByToggle(ctx, key, target) {
  const before = ctx.transport.frame();
  const choice = ctx.seekToggle.choose(key, before);
  ctx.bar.seek(choice.undo ? choice.before : target);
  if (choice.undo) ctx.undo.drop("seek");
  else ctx.undo.push("seek", () => ctx.bar.seek(before));
  ctx.bar.poke();
  return { undo: choice.undo, done: ctx.bar.queue.idle() };
}

// The frame `seconds` from `from`, kept within the replay.
export function stepTarget({ first, last, perSecond }, from, seconds) {
  return Math.min(last, Math.max(first, Math.round(from + seconds * perSecond)));
}

// To the next fight; Escape goes back. Without statistics no fight is known, and the bar's button
// is disabled.
export function seekToFight(ctx) {
  if (!ctx.stats) return;
  const from = ctx.bar.frame();
  const target = fightAhead(ctx.stats, from);
  if (target === null) {
    ctx.toasts.show({ text: "No more fights in this replay" });
    return;
  }
  ctx.seekToggle.forget();
  ctx.undo.push("seek", () => ctx.bar.seek(from));
  ctx.bar.seek(target);
  ctx.bar.poke();
}

// A step from the frame the bar shows, which is a seek still running when keys are pressed fast.
export function stepBy(ctx, seconds) {
  ctx.bar.seek(stepTarget(ctx.transport, ctx.bar.frame(), seconds));
  ctx.bar.poke();
}
