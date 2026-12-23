#include "Check.h"

#include "RenderInterfacePace.h"

using namespace RenderInterface;

namespace {

// Whether an update `seconds` after the last one waits.
bool Waits(double seconds, bool paused)
{
	UpdatePace pace;
	pace.Updated(100.0);
	return pace.SecondsToWait(100.0 + seconds, paused) > 0.0;
}

} // namespace

TEST("while the game plays an update comes at most every 4 ms")
{
	CHECK(Waits(0.003, false));
	CHECK(!Waits(0.005, false));
}

TEST("while the game is paused an update comes at most every 60th of a second")
{
	CHECK(Waits(0.016, true));
	CHECK(!Waits(0.017, true));
}

TEST("the first update never waits")
{
	CHECK(UpdatePace{}.SecondsToWait(100.0, true) <= 0.0);
}
