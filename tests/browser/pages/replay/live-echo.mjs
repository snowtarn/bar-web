// Engine log lines of a live game that the page also writes to its console as they come, so a
// run that ends without a result (a timeout, a closed tab) still shows them: our net player's
// (luaui-net-player.mjs), the game server's messages and sync problems.

const ECHOED = [
  /\[net-player\]/,
  /DESYNC|[Ss]ync error/,
  /\[(Pre)?Game::|GameServer|server connection/,
];

export function echoed(line) {
  return ECHOED.some((pattern) => pattern.test(line));
}
