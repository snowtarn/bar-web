#include "RenderInterfaceGrid.h"
#include "generated/RenderInterfaceLayout.h"

#include <algorithm>

namespace RenderInterface {

namespace {

enum Layer { AirLos, Radar, Sonar, Jammer, SonarJammer };

// Layer k's counts in the row holding line-of-sight row z, or null if it has none.
const std::uint16_t* RowOf(const LosLayer& layer, const std::vector<int>& rows, int z)
{
	return layer.counts.empty() ? nullptr : layer.counts.data() + std::size_t(rows[z]) * layer.width;
}

bool Seen(const std::uint16_t* row, const std::vector<int>& columns, int x)
{
	return row != nullptr && row[columns[x]] != 0;
}

const LosLayer& LayerOf(const GridLayers& layers, int k)
{
	const LosLayer* all[] = {&layers.airLos, &layers.radar, &layers.sonar, &layers.jammer, &layers.sonarJammer};
	return *all[k];
}

} // namespace

void GridMaker::Squares(int cells, int losMip, int layerMip, int layerSize, std::vector<int>& out)
{
	out.resize(cells);
	const int half = (1 << losMip) / 2; // squares, at mip 0
	for (int i = 0; i < cells; ++i) {
		const int middle = (i << losMip) + half;
		out[i] = std::clamp(middle >> layerMip, 0, std::max(0, layerSize - 1));
	}
}

void GridMaker::Prepare(const GridLayers& layers)
{
	const LosLayer& los = layers.los;
	for (int k = 0; k < LAYERS; ++k) {
		const LosLayer& layer = LayerOf(layers, k);
		Squares(los.width, los.mipLevel, layer.mipLevel, layer.width, columns[k]);
		Squares(los.height, los.mipLevel, layer.mipLevel, layer.height, rows[k]);
	}
}

void GridMaker::MakeRows(const GridLayers& layers, std::span<std::uint8_t> cells, int firstRow, int endRow) const
{
	const LosLayer& los = layers.los;
	if (cells.size() < std::size_t(los.width) * los.height)
		return;
	const std::uint8_t global = layers.globalLos ? (GRID_LOS | GRID_AIR_LOS) : 0;
	for (int z = firstRow; z < endRow && z < los.height; ++z) {
		const std::uint16_t* losRow = los.counts.data() + std::size_t(z) * los.width;
		const std::uint16_t* row[LAYERS];
		for (int k = 0; k < LAYERS; ++k)
			row[k] = RowOf(LayerOf(layers, k), rows[k], z);
		std::uint8_t* out = cells.data() + std::size_t(z) * los.width;
		for (int x = 0; x < los.width; ++x) {
			std::uint8_t cell = global;
			if (losRow[x] != 0)
				cell |= GRID_LOS;
			if (Seen(row[AirLos], columns[AirLos], x))
				cell |= GRID_AIR_LOS;
			if (Seen(row[Radar], columns[Radar], x) && !Seen(row[Jammer], columns[Jammer], x))
				cell |= GRID_RADAR;
			if (Seen(row[Sonar], columns[Sonar], x) && !Seen(row[SonarJammer], columns[SonarJammer], x))
				cell |= GRID_SONAR;
			out[x] = cell;
		}
	}
}

void GridMaker::Make(const GridLayers& layers, std::span<std::uint8_t> cells)
{
	Prepare(layers);
	MakeRows(layers, cells, 0, layers.los.height);
}

} // namespace RenderInterface
