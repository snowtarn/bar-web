#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceUnitPieces.h"

using namespace RenderInterface;

namespace {

constexpr int UNIT = 4;

Dimensions Dims()
{
	Dimensions dims;
	dims.maxUnits = 16;
	dims.pieceCapacity = 64;
	return dims;
}

void TwoPieces()
{
	StandIn::Reset();
	StandIn::Unit& unit = StandIn::Get().units[UNIT];
	unit.pieces = {{{0, 0, 0}, {0, 0, 0}, true, false}, {{0, 5, 0}, {0, 0, 0}, true, false}};
}

struct Written {
	std::uint32_t records = 0;
	std::uint32_t units = 0;
};

Written Publish(UnitPieces& pieces, int frame)
{
	Written written;
	pieces.Publish(frame, written.records, written.units);
	return written;
}

} // namespace

TEST("a new unit's pieces away from the identity are written with the next frame")
{
	TwoPieces();
	Block block(Dims());
	UnitPieces pieces(block);
	const Written written = Publish(pieces, 1);
	CHECK_EQ(written.records, 1u); // the pool starts every piece at the identity
	CHECK_EQ(written.units, 1u);
}

TEST("pieces the script did not move are not written again")
{
	TwoPieces();
	Block block(Dims());
	UnitPieces pieces(block);
	Publish(pieces, 1);
	CHECK_EQ(Publish(pieces, 2).records, 0u);
}

TEST("a moved piece is written with the next frame")
{
	TwoPieces();
	Block block(Dims());
	UnitPieces pieces(block);
	Publish(pieces, 1);
	StandIn::Get().units[UNIT].pieces[1].translation.y = 9.0f;
	CHECK_EQ(Publish(pieces, 2).records, 1u);
}

TEST("a removed unit's entry is emptied")
{
	TwoPieces();
	Block block(Dims());
	UnitPieces pieces(block);
	Publish(pieces, 1);
	StandIn::Get().units.erase(UNIT);
	pieces.Removed(UNIT);
	CHECK_EQ(Publish(pieces, 2).units, 1u);
}
