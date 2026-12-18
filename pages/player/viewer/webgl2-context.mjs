// The game canvas's WebGL2 context. A browser can offer WebGL2 when the page starts and still
// refuse it later, when the game is ready to be drawn.

const REFUSED =
  "This browser offered WebGL2 when the page started but refused it when the game was ready to draw. Reloading the page may help.";

export function gameWebGl2(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: false, depth: true, alpha: false });
  if (!gl) throw new Error(REFUSED);
  return gl;
}
