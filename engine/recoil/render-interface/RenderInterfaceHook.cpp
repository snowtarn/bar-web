// Entry points of the render interface:
// - BarRenderInterfaceStart(), called once by the engine's registration seam at
//   the end of CGame::LoadFinalize (a weak reference there: a build without this
//   file does nothing);
// - BarRenderInterfaceStop(), called at the start of CGame's destructor, also on reload;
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
#include "RenderInterfaceUiEngine.h"

#include "System/Config/ConfigHandler.h"
#include "System/Log/ILog.h"

#include <memory>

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

constexpr RenderInterface::Locator emptyLocator{RenderInterface::MAGIC, RenderInterface::LIVE_VERSION, 0, 0, 0, 0};
RenderInterface::Locator locator = emptyLocator;
std::unique_ptr<RenderInterface::Exporter> exporter;

} // namespace

void BarRenderInterfaceStart()
{
	if (exporter != nullptr)
		return;
	if (!configHandler->GetBool("RenderInterface")) {
		LOG("[RenderInterface] off (RenderInterface = 0)");
		return;
	}
	exporter = std::make_unique<RenderInterface::Exporter>(locator);
	{ void BarRecorderStart() __attribute__((weak)); if (BarRecorderStart) BarRecorderStart(); } // the recorder (engine/recorder/), if linked
}

void BarRenderInterfaceStop()
{
	if (!exporter)
		return;
	// A reload can end a game without GameOver. Finish its recording before
	// releasing the exporter and the block its readers point into.
	{ void BarRecorderStop() __attribute__((weak)); if (BarRecorderStop) BarRecorderStop(); }
	RenderInterface::UnbindUiBridge();
	locator = emptyLocator;
	exporter.reset();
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
