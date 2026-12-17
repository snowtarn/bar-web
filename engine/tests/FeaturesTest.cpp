#include "Check.h"
#include "StandIn.h"

#include "RenderInterfaceBlock.h"
#include "RenderInterfaceFeatureTable.h"
#include "RenderInterfaceFeatures.h"

using namespace RenderInterface;

namespace {

Dimensions Dims()
{
	Dimensions dims;
	dims.featureDefCount = 3;
	dims.featureCapacity = 128;
	dims.eventCapacity = 256;
	return dims;
}

Spring::FeatureState Rock(float x)
{
	return {1, -1, {x, 0.0f, 5.0f}, {0, 0, 1}, {0, 1, 0}, {1, 0, 0}, true};
}

void Defs()
{
	StandIn::Get().featureDefs[0] = {};
	StandIn::Get().featureDefs[1] = {{"rock", "rock.s3o", Spring::DRAWTYPE_MODEL, 2, 2}, Spring::Model{4, 6, "a", "b"}};
	StandIn::Get().featureDefs[2] = {{"tree", "", Spring::DRAWTYPE_TREE + 3, 1, 1}, std::nullopt};
}

} // namespace

TEST("the block starts with the map's features")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().features[7] = Rock(10.0f);
	Block block(Dims());
	Features features(block);
	features.PublishAll(0);
	const FeatureTable table(block);
	CHECK(table.Holds(7));
	CHECK_EQ(table.Slot(7).position[0], 10.0f);
	CHECK_EQ(table.Slot(7).team, NO_TEAM);
}

TEST("a feature definition's tree type and footprint")
{
	StandIn::Reset();
	Defs();
	FeatureDefRecord records[3]{};
	FillFeatureDefs(records);
	CHECK(records[2].flags & FEATURE_DEF_TREE);
	CHECK_EQ(records[2].treeType, 3u);
	CHECK_EQ(records[1].footprintX, 16.0f);
	CHECK(records[1].flags & FEATURE_DEF_MODEL_KNOWN);
}

TEST("a moved feature is rewritten in the next frame")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().features[7] = Rock(10.0f);
	Block block(Dims());
	Features features(block);
	features.PublishAll(0);
	StandIn::Get().features[7] = Rock(20.0f);
	features.Moved(7);
	CHECK_EQ(features.Publish(1), 1u);
	CHECK_EQ(FeatureTable(block).Slot(7).position[0], 20.0f);
}

TEST("a destroyed feature leaves the table")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().features[7] = Rock(10.0f);
	Block block(Dims());
	Features features(block);
	features.PublishAll(0);
	StandIn::Get().features.erase(7);
	features.Destroyed(7);
	features.Publish(1);
	CHECK(!FeatureTable(block).Holds(7));
}

TEST("a feature gone without a call-in is caught by the round robin")
{
	StandIn::Reset();
	Defs();
	StandIn::Get().features[3] = Rock(10.0f);
	Block block(Dims());
	Features features(block);
	features.PublishAll(0);
	StandIn::Get().features.erase(3);
	for (int frame = 1; frame <= static_cast<int>(Features::ROUND_ROBIN_FRAMES); ++frame)
		features.Publish(frame);
	CHECK(!FeatureTable(block).Holds(3));
}

TEST("the summary goes to the log")
{
	StandIn::Reset();
	Defs();
	Block block(Dims());
	Features features(block);
	features.LogSummary();
	CHECK_EQ(StandIn::Get().echoes.size(), 1u);
}
