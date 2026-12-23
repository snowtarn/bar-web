// Entry points of the render interface:
// - BarRenderInterfaceStart(), called once by the engine's registration seam at
//   the end of CGame::LoadFinalize (a weak reference there: a build without this
//   file does nothing);
// - BarRenderInterfaceHeightMapChanged(), called by the engine's seam in
//   CReadMap::UpdateHeightMapSynced with each rectangle of the heightmap the
//   simulation changed (a weak reference there too);
// - BarRenderInterfaceDrawsWorld(), asked by the engine's seams in CGame::Draw and
//   CWorldDrawer::Update whether it draws the world itself (a weak reference there:
//   without this file it always does);
// - bar_render_interface(), exported from the wasm module: the address of the
//   Locator through which a reader finds the block.
#include "RenderInterfaceHook.h"
#include "RenderInterfaceExporter.h"

#include "System/Config/ConfigHandler.h"
#include "System/Log/ILog.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define BAR_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define BAR_EXPORT
#endif

CONFIG(bool, RenderInterface)
	.defaultValue(true)
	.description("Publish the simulation state for renderers through the render interface (bar-web).");

CONFIG(bool, RenderInterfaceDrawWorld)
	.defaultValue(true)
	.description("Render interface (bar-web): 0 skips the engine's own world drawing and its draw-side updates of units, features, projectiles and screen icons: a page that draws from the render interface needs none of it. LuaUI's screen drawing goes on.");

CONFIG(bool, RenderInterfaceLuaUI)
	.defaultValue(true)
	.description("Render interface (bar-web): 0 turns LuaUI (the game's widgets) off once the game has loaded.");

CONFIG(bool, RenderInterfaceSkipLobby)
	.defaultValue(false)
	.description("Render interface (bar-web): 1 reads a replay's time before the game (its recorded lobby wait) at once instead of in real time.");

namespace {

RenderInterface::Locator locator{RenderInterface::MAGIC, RenderInterface::LIVE_VERSION, 0, 0, 0, 0};

// Never deleted: it lives as long as the game, and the engine exits with it.
RenderInterface::Exporter* exporter = nullptr;

} // namespace

void BarRenderInterfaceStart()
{
	if (exporter != nullptr)
		return;
	if (!configHandler->GetBool("RenderInterface")) {
		LOG("[RenderInterface] off (RenderInterface = 0)");
		return;
	}
	exporter = new RenderInterface::Exporter(locator);
	{ void BarRecorderStart() __attribute__((weak)); if (BarRecorderStart) BarRecorderStart(); } // the recorder (engine/recorder/), if linked
}

void BarRenderInterfaceHeightMapChanged(int x1, int z1, int x2, int z2)
{
	if (exporter != nullptr)
		exporter->HeightMapChanged(x1, z1, x2, z2);
}

bool BarRenderInterfaceDrawsWorld()
{
	static const bool draws = configHandler->GetBool("RenderInterfaceDrawWorld");
	return draws;
}

extern "C" BAR_EXPORT const RenderInterface::Locator* bar_render_interface()
{
	return &locator;
}
