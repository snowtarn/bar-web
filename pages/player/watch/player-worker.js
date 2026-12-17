// The decoder's worker beside the watch page: a bundled watch.mjs
// starts it from here (renderer/ts/stream's open.ts names "./player-worker.js"
// next to itself), and the landing page fetches it ahead.
import "../../../renderer/ts/stream/dist/worker/player-worker.js";
