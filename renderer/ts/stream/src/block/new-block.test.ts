import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BuilderListHeader,
  FeatureTableHeader,
  GameEventLogHeader,
  Header,
  ProjectileTableHeader,
  TableHeader,
  TerrainLogHeader,
  ViewStatus,
} from "../../../scene/dist/interface.js";
import { FIXTURE, layout } from "../testing/recording.ts";
import { placeRegions } from "./new-block.ts";

const view = new DataView(FIXTURE.buffer, FIXTURE.byteOffset);
const header = (field: number) => view.getUint32(field, true);
const inRegion = (offset: number, field: number) => header(header(offset) + field);
const countIn = (table: number) => inRegion(table, TableHeader.count);

test("the regions lie where the engine puts them", () => {
  const { at, slotBytes, blockBytes } = placeRegions({
    maxUnits: layout.maxUnits,
    heightmapWidth: layout.heightmap.width,
    heightmapHeight: layout.heightmap.height,
    unitDefCount: countIn(Header.unitDefsOffset),
    teamCount: countIn(Header.teamsOffset),
    weaponDefCount: countIn(Header.weaponDefsOffset),
    featureDefCount: countIn(Header.featureDefsOffset),
    iconTypeCount: countIn(Header.iconTypesOffset),
    soundItemCount: countIn(Header.soundItemsOffset),
    playerCount: countIn(Header.playersOffset),
    pieceCapacity: layout.pool.capacity,
    projectileCapacity: inRegion(Header.projectilesOffset, ProjectileTableHeader.capacity),
    eventCapacity: layout.eventRecords.capacity,
    featureCapacity: inRegion(Header.featuresOffset, FeatureTableHeader.capacity),
    builderCapacity: inRegion(Header.buildersOffset, BuilderListHeader.capacity),
    gameEventCapacity: inRegion(Header.gameEventsOffset, GameEventLogHeader.capacity),
    terrainChangeCapacity: inRegion(Header.terrainOffset, TerrainLogHeader.capacity),
    gridWidth: inRegion(Header.viewOffset, ViewStatus.gridWidth),
    gridHeight: inRegion(Header.viewOffset, ViewStatus.gridHeight),
  });
  for (const [region, offset] of Object.entries(at)) {
    const field = Header[`${region}Offset` as keyof typeof Header];
    if (field !== undefined) assert.equal(offset, header(field), region);
  }
  assert.equal(slotBytes, header(Header.frameSlotBytes));
  assert.equal(blockBytes, FIXTURE.length);
});
