// Our own engine plays on after a win or a loss, unseen behind the end screen. It rests from then
// on. A game with other people goes on for them, on a server or in a room that our engine hosts.

export function pauseAtEnd(run) {
  if (run.net || run.backToRoom) return;
  run.viewer?.setPlayback({ speed: 0, paused: true });
}
