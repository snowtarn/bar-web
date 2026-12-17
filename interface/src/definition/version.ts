// The render interface's two versions (docs/render-interface.md, "Versioning").
//
// The layout version: the block's layout and meaning. Written into the block's
// header; carried by raw recordings and stream manifests and checked by the stream
// player and the encoder, so one more means every recording is made again.
export const LAYOUT_VERSION = 13;

// The live version: the locator and what lies beside the block for live play only
// (the command ring). Written into the locator and checked by the engine page;
// never recorded. It continues the numbers the locator carried before the split
// (13), so an engine from before it is refused. 15: the ring's action and click
// messages and the engine's selection. 16: the request to LuaUI's data source and the answer ring.
// 17: the UI channel (LuaUI's drawn 2D panels as a draw list) and the ring's UI input message.
// 18: the ring's key message (the engine's key bindings resolve the page's keys) and the last
// key's actions.
export const LIVE_VERSION = 18;
