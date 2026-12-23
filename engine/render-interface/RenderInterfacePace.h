// How often the engine's main loop comes round. The headless engine's loop has nothing to wait
// for but the simulation: between two frames it would run its updates and draw its hidden
// picture back to back, thousands of times a second, and keep a core busy for nothing.
#pragma once

namespace RenderInterface {

class UpdatePace {
public:
	// Paused, enough for the page's camera, selection and commands, which the next update applies.
	static constexpr double PAUSED_SECONDS = 1.0 / 60.0;
	// Playing, a frame of the simulation still starts within a small part of its time.
	static constexpr double PLAYING_SECONDS = 1.0 / 250.0;

	// How long an update at `nowSeconds` has to wait to come no sooner after the last one than
	// that; 0 or less: not at all. An update that simulated for longer never waits.
	double SecondsToWait(double nowSeconds, bool paused) const
	{
		return updatedAt + (paused ? PAUSED_SECONDS : PLAYING_SECONDS) - nowSeconds;
	}

	void Updated(double nowSeconds) { updatedAt = nowSeconds; }

private:
	double updatedAt = 0.0; // the end of the last update, with its wait
};

} // namespace RenderInterface
