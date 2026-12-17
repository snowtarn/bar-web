// A unit's details for the info panel, on request: health, experience,
// resources, what it builds, its definition's names and picture, and its
// command queue (a factory's is its build queue, then its rally orders). Read through the
// spring/ layer; engine-free.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>

namespace RenderInterface {

// The details of unit `unitId` now; status NoUnit if there is none.
DetailsAnswer DetailsOf(std::uint32_t unitId, std::int32_t frame);

// Answers the renderer's details requests: a new one at once, then again
// every DETAILS_FRAMES simulation frames while it stands.
class Details {
public:
	// On every draw tick; returns whether it answered.
	template <class Block> bool Poll(Block& block, std::int32_t frame)
	{
		DetailsRequest request{};
		if (block.ReadNewDetailsRequest(request)) {
			unitId = request.unitId;
			requestSequence = request.sequence;
		} else if (unitId == NO_UNIT || frame - answeredFrame < DETAILS_FRAMES) {
			return false;
		}
		DetailsAnswer answer = DetailsOf(unitId, frame);
		answer.requestSequence = requestSequence;
		block.PublishDetails(answer);
		answeredFrame = frame;
		++answers;
		return true;
	}

	static constexpr std::int32_t DETAILS_FRAMES = 10;
	std::uint32_t answers = 0;

private:
	std::uint32_t unitId = NO_UNIT;
	std::uint32_t requestSequence = 0;
	std::int32_t answeredFrame = -1;
};

} // namespace RenderInterface
