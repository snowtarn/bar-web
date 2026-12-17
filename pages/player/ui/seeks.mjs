// A seek chosen by a control, by the toggle rule: the same control again, or Escape, goes back.

export function seekByToggle(ctx, key, target) {
  const before = ctx.transport.frame();
  const choice = ctx.seekToggle.choose(key, before);
  ctx.bar.seek(choice.undo ? choice.before : target);
  if (choice.undo) ctx.undo.drop("seek");
  else ctx.undo.push("seek", () => ctx.bar.seek(before));
  ctx.bar.poke();
  return { undo: choice.undo, done: ctx.bar.queue.idle() };
}
