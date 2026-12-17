// A test-only writer of render interface blocks, laid out as the engine side's
// RenderInterfaceBlock.cpp lays them out (checked byte for byte against its
// fixture in block.test.mjs). Lets the renderer run without an engine.
//
// Records are written field by field by name (writeRecord), with the offsets,
// sizes and values of the interface's definition (interface/src/definition,
// through the renderer's generated module): this file knows no offsets. What
// it does know is the engine side's placement of the regions (blockLayout).

import {
  RenderInterface as RI,
  readField,
  writeRecord,
} from "../../../../renderer/ts/scene/dist/index.js";

const ALIGN = 64; // every region's start (RenderInterfaceBlock.cpp's ALIGNMENT)
const SLOTS = 2; // frame slots (FRAME_SLOTS)
const ANGLE_STEP = Math.fround(RI.PIECE_ANGLE_STEP); // as the engine side's float constant
const STATISTICS = Object.keys(RI.FieldTypes.TeamStatisticsRecord).filter((k) => k !== "flags");
const RESOURCES = ["current", "storage", "pull", "income", "expense", "share", "excess"];

const align = (n) => Math.ceil(n / ALIGN) * ALIGN;
// Bytes of a region: its header, then `count` records.
const region = (header, record, count) => header.bytes + count * record.bytes;

// The fixed records after the header, one after the other, as Block places them.
const AT = (() => {
  const cameraIn = RI.Header.bytes;
  const cameraEcho = cameraIn + RI.CameraRecord.bytes;
  const playbackIn = cameraEcho + RI.CameraRecord.bytes;
  const playbackStatus = playbackIn + RI.PlaybackRequest.bytes;
  const assetRequest = playbackStatus + RI.PlaybackStatus.bytes;
  const assetResponse = assetRequest + RI.AssetRequest.bytes;
  const mapInfo = assetResponse + RI.AssetResponse.bytes + 32;
  const lighting = mapInfo + RI.MapInfoRecord.bytes;
  const heightmap = lighting + RI.LightingRecord.bytes;
  return {
    cameraIn,
    cameraEcho,
    playbackIn,
    playbackStatus,
    assetRequest,
    assetResponse,
    mapInfo,
    lighting,
    heightmap,
  };
})();

function blockLayout({
  maxUnits,
  width,
  height,
  unitDefCount = 0,
  teamCount = 0,
  pieceCapacity = 0,
  weaponDefCount = 0,
  projectileCapacity = 0,
  eventCapacity = 0,
  featureDefCount = 0,
  featureCapacity = 0,
  iconTypeCount = 0,
  builderCapacity = 0,
  playerCount = 0,
  gridWidth = 0,
  gridHeight = 0,
  gameEventCapacity = 0,
  soundItemCount = 0,
  terrainChangeCapacity = 0,
}) {
  const capacity = 2 * maxUnits;
  const table = (record, count) => region(RI.TableHeader, record, count);
  const unitDefsOffset = align(AT.heightmap + width * height * 4);
  const teamsOffset = align(unitDefsOffset + table(RI.UnitDefRecord, unitDefCount));
  const slotOffset = align(teamsOffset + table(RI.TeamRecord, teamCount));
  const slotBytes = align(region(RI.FrameSlotHeader, RI.UnitRecord, capacity));
  const pieceDirectoryOffset = slotOffset + SLOTS * slotBytes;
  const piecePoolOffset = align(pieceDirectoryOffset + maxUnits * RI.PieceDirectoryEntry.bytes);
  const weaponDefsOffset = align(piecePoolOffset + pieceCapacity * RI.PieceRecord.bytes);
  const projectilesOffset = align(weaponDefsOffset + table(RI.WeaponDefRecord, weaponDefCount));
  const eventsOffset = align(
    projectilesOffset + region(RI.ProjectileTableHeader, RI.ProjectileRecord, projectileCapacity),
  );
  const featureDefsOffset = align(
    eventsOffset + region(RI.EventRingHeader, RI.EventRecord, eventCapacity),
  );
  const featuresOffset = align(featureDefsOffset + table(RI.FeatureDefRecord, featureDefCount));
  const iconTypesOffset = align(
    featuresOffset + region(RI.FeatureTableHeader, RI.FeatureRecord, featureCapacity),
  );
  const buildersOffset = align(iconTypesOffset + table(RI.IconTypeRecord, iconTypeCount));
  const groundOffset = align(
    buildersOffset + region(RI.BuilderListHeader, RI.BuilderRecord, builderCapacity),
  );
  return {
    capacity,
    unitDefsOffset,
    teamsOffset,
    slotOffset,
    slotBytes,
    pieceDirectoryOffset,
    piecePoolOffset,
    weaponDefsOffset,
    projectilesOffset,
    eventsOffset,
    featureDefsOffset,
    featuresOffset,
    iconTypesOffset,
    buildersOffset,
    groundOffset,
    ...teamsAndRequestsLayout(groundOffset + RI.GroundRecord.bytes, {
      maxUnits,
      teamCount,
      playerCount,
      gridWidth,
      gridHeight,
      gameEventCapacity,
      soundItemCount,
      terrainChangeCapacity,
    }),
  };
}

// The team states, players, view and details after the ground record,
// the team statistics and the game event log after the details,
// the sound item table after the game event log, the water record after it
// the orders request and answer, and the terrain log last.
function teamsAndRequestsLayout(
  end,
  {
    maxUnits,
    teamCount,
    playerCount,
    gridWidth,
    gridHeight,
    gameEventCapacity,
    soundItemCount,
    terrainChangeCapacity,
  },
) {
  const teamStatesOffset = align(end);
  const playersOffset = align(
    teamStatesOffset + region(RI.TeamStateHeader, RI.TeamStateRecord, teamCount),
  );
  const viewRequestOffset = align(
    playersOffset + region(RI.TableHeader, RI.PlayerRecord, playerCount),
  );
  const viewOffset = align(viewRequestOffset + RI.ViewRequest.bytes);
  const part = RI.ViewPartHeader.bytes;
  const unitFlags = RI.ViewStatus.bytes;
  const grid = align(unitFlags + part + maxUnits);
  const radar = align(grid + part + gridWidth * gridHeight);
  const viewBytes = align(radar + part + maxUnits * RI.RadarErrorRecord.bytes);
  const detailsRequestOffset = align(viewOffset + viewBytes);
  const detailsOffset = align(detailsRequestOffset + RI.DetailsRequest.bytes);
  const teamStatisticsOffset = align(detailsOffset + RI.DetailsAnswer.bytes);
  const gameEventsOffset = align(
    teamStatisticsOffset + region(RI.TeamStatisticsHeader, RI.TeamStatisticsRecord, teamCount),
  );
  const soundItemsOffset = align(
    gameEventsOffset + region(RI.GameEventLogHeader, RI.GameEventRecord, gameEventCapacity),
  );
  const waterOffset = align(
    soundItemsOffset + region(RI.TableHeader, RI.SoundItemRecord, soundItemCount),
  );
  const ordersRequestOffset = align(waterOffset + RI.WaterRecord.bytes);
  const ordersOffset = align(ordersRequestOffset + RI.OrdersRequest.bytes);
  const terrainOffset = align(ordersOffset + RI.OrdersAnswer.bytes);
  return {
    teamStatesOffset,
    playersOffset,
    viewRequestOffset,
    viewOffset,
    view: { unitFlags, grid, radar },
    detailsRequestOffset,
    detailsOffset,
    teamStatisticsOffset,
    gameEventsOffset,
    soundItemsOffset,
    waterOffset,
    ordersRequestOffset,
    ordersOffset,
    terrainOffset,
    blockBytes: align(
      terrainOffset + region(RI.TerrainLogHeader, RI.TerrainChangeRecord, terrainChangeCapacity),
    ),
  };
}

// A command {id, options, params} as a command record.
function commandRecord(c) {
  return {
    id: c.id,
    options: c.options,
    paramCount: c.params.length,
    params: Array.from({ length: RI.COMMAND_PARAMS }, (_, k) => c.params[k] ?? 0),
  };
}

// An orders entry for unit `u` whose records start at pool record `first`.
function orderEntry(u, first) {
  if (!u.commands) return { unitId: u.unitId, first, status: RI.OrdersStatus.NoUnit };
  return {
    unitId: u.unitId,
    first,
    commandsWritten: u.commands.length,
    commandCount: u.commandCount,
    rallyWritten: u.rally.length,
    rallyCount: u.rallyCount,
    status: RI.OrdersStatus.Ok,
  };
}

export class SyntheticBlock {
  constructor(buffer, offset, dims) {
    this.dims = {
      unitDefCount: 0,
      teamCount: 0,
      pieceCapacity: 0,
      weaponDefCount: 0,
      projectileCapacity: 0,
      eventCapacity: 0,
      featureDefCount: 0,
      featureCapacity: 0,
      iconTypeCount: 0,
      builderCapacity: 0,
      playerCount: 0,
      gridWidth: 0,
      gridHeight: 0,
      gridCellSize: 0,
      statisticsHistoryFrames: 0,
      gameEventCapacity: 0,
      soundItemCount: 0,
      terrainChangeCapacity: 0,
      ...dims,
    };
    this.featureWrites = 0;
    this.featuresLive = 0;
    this.slotsUsed = new Uint8Array(this.dims.projectileCapacity); // projectile slots taken
    this.nextPiece = 0; // the pool's first record never handed out
    this.epoch = 0; // the seek epoch, and the publish count of its first frame
    this.epochPublish = 0;
    this.following = -1; // the frame that would follow on (-1: none published yet)
    this.layout = blockLayout(this.dims);
    this.bytes = new Uint8Array(buffer, offset, this.layout.blockBytes);
    this.view = new DataView(buffer, offset, this.layout.blockBytes);
    this.u32 = new Uint32Array(buffer, offset, this.layout.blockBytes / 4);
    this.f32 = new Float32Array(buffer, offset, this.layout.blockBytes / 4);
    this.i32 = new Int32Array(buffer, offset, this.layout.blockBytes / 4);
    this.writeHeader();
  }

  // Writes fields of a record at byte `at`, by name.
  put(at, record, values) {
    writeRecord(this.view, at, record, values);
  }

  get(at, record, field, count) {
    return readField(this.view, at, record, field, count);
  }

  // The word index of a record's field, for atomic access.
  wordOf(at, record, field) {
    return (at + RI[record][field]) / 4;
  }

  get publishCount() {
    return Atomics.load(this.u32, RI.Header.publishCount / 4);
  }

  writeHeader() {
    const l = this.layout;
    const d = this.dims;
    const offsets = Object.fromEntries(Object.entries(l).filter(([k]) => k in RI.Header));
    this.put(0, "Header", {
      ...offsets,
      magic: RI.MAGIC,
      version: RI.LAYOUT_VERSION,
      headerBytes: RI.Header.bytes,
      state: RI.State.Empty,
      maxUnits: d.maxUnits,
      unitRecordBytes: RI.UnitRecord.bytes,
      frameSlotCount: SLOTS,
      frameSlotOffset: l.slotOffset,
      frameSlotBytes: l.slotBytes,
      frameSlotCapacity: l.capacity,
      heightmapOffset: AT.heightmap,
      heightmapWidth: d.width,
      heightmapHeight: d.height,
      squareSize: d.squareSize,
      cameraInOffset: AT.cameraIn,
      cameraEchoOffset: AT.cameraEcho,
      mapInfoOffset: AT.mapInfo,
      playbackInOffset: AT.playbackIn,
      playbackStatusOffset: AT.playbackStatus,
      assetRequestOffset: AT.assetRequest,
      assetResponseOffset: AT.assetResponse,
      lightingOffset: AT.lighting,
      piecePoolCapacity: d.pieceCapacity,
      pieceRecordBytes: RI.PieceRecord.bytes,
    });
    for (let s = 0; s < SLOTS; s++)
      this.put(this.slotAt(s), "FrameSlotHeader", { recordsOffset: RI.FrameSlotHeader.bytes });
    this.table(l.unitDefsOffset, "UnitDefRecord", d.unitDefCount);
    this.table(l.teamsOffset, "TeamRecord", d.teamCount);
    this.table(l.weaponDefsOffset, "WeaponDefRecord", d.weaponDefCount);
    this.table(l.featureDefsOffset, "FeatureDefRecord", d.featureDefCount);
    this.table(l.iconTypesOffset, "IconTypeRecord", d.iconTypeCount);
    this.table(l.soundItemsOffset, "SoundItemRecord", d.soundItemCount);
    this.list(l.projectilesOffset, "ProjectileTableHeader", "ProjectileRecord", {
      capacity: d.projectileCapacity,
    });
    this.list(l.eventsOffset, "EventRingHeader", "EventRecord", { capacity: d.eventCapacity });
    this.list(l.featuresOffset, "FeatureTableHeader", "FeatureRecord", {
      capacity: d.featureCapacity,
    });
    this.list(l.buildersOffset, "BuilderListHeader", "BuilderRecord", {
      frame: -1,
      capacity: d.builderCapacity,
    });
    this.writeInitialRegions();
  }

  // A table's header (TableHeader): `count` records of `record`.
  table(at, record, count) {
    this.put(at, "TableHeader", {
      count,
      recordBytes: RI[record].bytes,
      recordsOffset: RI.TableHeader.bytes,
    });
  }

  // A region's own header: its record size and where its records start, and `values`.
  list(at, header, record, values) {
    this.put(at, header, {
      recordBytes: RI[record].bytes,
      recordsOffset: RI[header].bytes,
      ...values,
    });
  }

  // The parts' initial values, as Block's constructor writes them.
  writeInitialRegions() {
    const l = this.layout;
    const d = this.dims;
    this.list(l.teamStatesOffset, "TeamStateHeader", "TeamStateRecord", {
      frame: -1,
      count: d.teamCount,
    });
    this.table(l.playersOffset, "PlayerRecord", d.playerCount);
    this.put(l.viewRequestOffset, "ViewRequest", { allyTeam: RI.NO_ALLY_TEAM });
    this.put(l.viewOffset, "ViewStatus", {
      allyTeam: RI.NO_ALLY_TEAM,
      sinceFrame: -1,
      unitFlagsOffset: l.view.unitFlags,
      unitFlagsCapacity: d.maxUnits,
      gridOffset: l.view.grid,
      gridWidth: d.gridWidth,
      gridHeight: d.gridHeight,
      gridCellSize: d.gridCellSize,
      radarOffset: l.view.radar,
      radarCapacity: d.maxUnits,
    });
    for (const part of [l.view.unitFlags, l.view.grid, l.view.radar])
      this.put(l.viewOffset + part, "ViewPartHeader", { frame: -1, allyTeam: RI.NO_ALLY_TEAM });
    this.put(l.detailsRequestOffset, "DetailsRequest", { unitId: RI.NO_UNIT });
    this.put(l.detailsOffset, "DetailsAnswer", {
      commandsOffset: RI.DetailsAnswer.commands,
      commandBytes: RI.CommandRecord.bytes,
    });
    this.put(l.ordersOffset, "OrdersAnswer", {
      poolOffset: RI.OrdersAnswer.pool,
      poolCapacity: RI.ORDER_POOL_RECORDS,
      commandBytes: RI.CommandRecord.bytes,
    });
    this.writeStatisticsHeaders();
  }

  // The team statistics' and the game event log's headers.
  writeStatisticsHeaders() {
    const l = this.layout;
    const d = this.dims;
    this.list(l.teamStatisticsOffset, "TeamStatisticsHeader", "TeamStatisticsRecord", {
      frame: -1,
      count: d.teamCount,
      historyFrames: d.statisticsHistoryFrames,
    });
    this.list(l.gameEventsOffset, "GameEventLogHeader", "GameEventRecord", {
      capacity: d.gameEventCapacity,
    });
    this.list(l.terrainOffset, "TerrainLogHeader", "TerrainChangeRecord", {
      capacity: d.terrainChangeCapacity,
      frame: -1,
    });
  }

  slotAt(slot) {
    return this.layout.slotOffset + slot * this.layout.slotBytes;
  }

  // Record `i` of a table or list whose header is at `at`.
  recordAt(at, header, record, i) {
    return at + RI[header].bytes + i * RI[record].bytes;
  }

  // Runs write() between making a record's sequence odd and even again.
  locked(sequenceWord, write) {
    Atomics.add(this.u32, sequenceWord, 1);
    write();
    Atomics.add(this.u32, sequenceWord, 1);
  }

  // Writes records of a table under its sequence: `values(item)` for each item at index `id(item)`.
  publishTable(at, record, items, values, id = (item) => item.id) {
    this.locked(at / 4, () => {
      for (const [i, item] of items.entries())
        this.put(this.recordAt(at, "TableHeader", record, id(item, i)), record, values(item));
    });
  }

  // defs: [{id, flags, footprintX, footprintZ, height, radius, name, model, textures,
  // iconType, techLevel, commander}]
  publishUnitDefs(defs) {
    this.publishTable(this.layout.unitDefsOffset, "UnitDefRecord", defs, (d) => ({
      id: d.id,
      flags: d.flags | (d.commander ? RI.DefFlags.Commander : 0),
      footprintX: d.footprintX,
      footprintZ: d.footprintZ,
      height: d.height,
      radius: d.radius,
      iconType: d.iconType ?? 0,
      techLevel: d.techLevel ?? 0,
      name: d.name,
      model: d.model,
      textures: d.textures,
    }));
  }

  // teams: [{id, allyTeam, colour (r | g << 8 | b << 16 | a << 24), flags, name}]
  publishTeams(teams) {
    this.publishTable(this.layout.teamsOffset, "TeamRecord", teams, (t) => t);
  }

  // map: {flags, minHeight, maxHeight, waterSurfaceColour, waterPlaneColour, name, fileName};
  // lighting: {sunDirection, specularExponent, modelAmbient, modelDiffuse, modelSpecular}
  // ground: {diffuseAlpha, splatScales, splatMults, ambient, diffuse, specular,
  // detailTex, splatDistrTex, splatDetailNormalTex: [4 names], blendNormalsTex}, or none
  // water: {absorb, baseColour, minColour, surfaceAlpha, ambientFactor, specularColour,
  // specularFactor, specularPower, fresnelMin, fresnelMax, fresnelPower}, or none
  publishMap(heights, map, lighting, ground = null, water = null) {
    if (ground) this.writeGround(ground);
    if (water)
      this.put(this.layout.waterOffset, "WaterRecord", { flags: RI.WaterFlags.Present, ...water });
    this.f32.set(heights, AT.heightmap / 4);
    this.put(AT.mapInfo, "MapInfoRecord", map);
    this.put(AT.lighting, "LightingRecord", lighting);
    Atomics.store(this.u32, RI.Header.state / 4, RI.State.Running);
  }

  writeGround({ diffuseAlpha, ...names }) {
    const flags = diffuseAlpha ? RI.GroundFlags.DiffuseAlpha : 0;
    this.put(this.layout.groundOffset, "GroundRecord", { flags, ...names });
  }

  // The frame published next, before anything of it is written: if it
  // does not follow the last one (or `jump`: a step while paused), a seek epoch
  // begins (Block::NextFrame). Returns whether one did; then publish the
  // playback status before the frame.
  nextFrame(frame, jump = false) {
    const begins = jump || frame !== this.following;
    if (begins) {
      this.epoch++;
      this.epochPublish = this.publishCount + 1;
    }
    this.following = frame + 1;
    return begins;
  }

  // units: [{id, def, team, flags, x, y, z, and heading or orientation (a
  // quaternion) or packed (its four halves as written), health, built (0..1)}];
  // pieces: the counts of piece data written for the frame, {records, units};
  // projectiles: the slots written for it. The slot also records the event ring's count.
  publishFrame(frame, units, pieces = { records: 0, units: 0 }, projectiles = 0) {
    const slot = this.slotAt(this.publishCount % SLOTS);
    this.locked(slot / 4, () => {
      units.forEach((u, i) => {
        this.put(this.recordAt(slot, "FrameSlotHeader", "UnitRecord", i), "UnitRecord", {
          id: u.id,
          unitDefId: u.def ?? 0,
          team: u.team ?? 0,
          flags: u.flags ?? 0,
          x: u.x,
          y: u.y,
          z: u.z,
          orientation: orientationHalves(u),
          health: fraction(u.health ?? 1),
          buildProgress: fraction(u.built ?? 1),
        });
      });
      this.put(slot, "FrameSlotHeader", {
        frame,
        unitCount: units.length,
        piecesWritten: pieces.records,
        pieceUnitsWritten: pieces.units,
        eventsEnd: this.get(this.layout.eventsOffset, "EventRingHeader", "written"),
        projectilesWritten: projectiles,
      });
    });
    Atomics.add(this.u32, RI.Header.publishCount / 4, 1);
  }

  // What the engine side does with a camera it read: echo it.
  echoCamera(frame) {
    const input = AT.cameraIn;
    const echo = AT.cameraEcho;
    this.locked(echo / 4, () => {
      this.bytes.copyWithin(echo + 4, input + 4, input + RI.CameraRecord.bytes);
      this.put(echo, "CameraRecord", {
        frame,
        inputSequence: Atomics.load(this.u32, input / 4),
      });
    });
  }

  // status: {frame, speedFactor, wantedSpeed, paused, requestSequence}, with the writer's epoch.
  publishPlaybackStatus(status) {
    this.locked(AT.playbackStatus / 4, () => {
      this.put(AT.playbackStatus, "PlaybackStatus", {
        frame: status.frame,
        speedFactor: status.speedFactor,
        wantedSpeed: status.wantedSpeed,
        paused: status.paused ? 1 : 0,
        requestSequence: status.requestSequence,
        epoch: this.epoch,
        epochPublish: this.epochPublish,
      });
    });
  }

  // The renderer's latest playback request: {sequence, speed, paused}.
  playbackRequest() {
    const field = (name) => this.get(AT.playbackIn, "PlaybackRequest", name);
    return {
      sequence: Atomics.load(this.u32, AT.playbackIn / 4),
      speed: field("speed"),
      paused: field("paused") !== 0,
    };
  }

  // The renderer's latest asset request: {sequence, path}.
  assetRequest() {
    const path = this.get(AT.assetRequest, "AssetRequest", "path");
    return { sequence: Atomics.load(this.u32, AT.assetRequest / 4), path };
  }

  // answer: {requestSequence, status, byteLength, dataOffset}
  publishAssetResponse(answer) {
    this.locked(AT.assetResponse / 4, () => {
      this.put(AT.assetResponse, "AssetResponse", {
        ...answer,
        dataOffset: BigInt(answer.dataOffset),
      });
    });
  }

  // ---- pieces ----

  pieceEntryAt(id) {
    return this.layout.pieceDirectoryOffset + id * RI.PieceDirectoryEntry.bytes;
  }

  pieceAt(record) {
    return this.layout.piecePoolOffset + record * RI.PieceRecord.bytes;
  }

  // Gives unit `id` `count` records (identity, visible) from the end of the pool,
  // as the engine side's PiecePool does while nothing was freed.
  addPieces(id, def, count, frame) {
    const at = this.pieceEntryAt(id);
    const first = this.nextPiece;
    this.nextPiece += count;
    this.locked(at / 4, () => {
      this.bytes.fill(0, this.pieceAt(first), this.pieceAt(first + count));
      this.put(at, "PieceDirectoryEntry", {
        frame,
        firstRecord: first,
        pieceCount: count,
        unitDefId: def,
      });
    });
  }

  // Empties unit `id`'s entry (its records are not reused here).
  removePieces(id) {
    const at = this.pieceEntryAt(id);
    this.locked(at / 4, () => this.put(at, "PieceDirectoryEntry", { pieceCount: 0 }));
  }

  // changes: [{piece, translation: [x, y, z], rotation: [x, y, z] (radians), visible}]
  writePieces(id, frame, changes) {
    const at = this.pieceEntryAt(id);
    const first = this.get(at, "PieceDirectoryEntry", "firstRecord");
    this.locked(at / 4, () => {
      for (const change of changes)
        this.put(this.pieceAt(first + change.piece), "PieceRecord", quantisedPiece(change));
      this.put(at, "PieceDirectoryEntry", { frame });
    });
  }

  // ---- weapons, projectiles, events ----

  // defs: [{id, kind, colour (r | g << 8 | b << 16 | a << 24), size, thickness, areaOfEffect,
  // range, name, harmless, nuclear, model}]
  publishWeaponDefs(defs) {
    this.publishTable(this.layout.weaponDefsOffset, "WeaponDefRecord", defs, (d) => {
      const { harmless, nuclear, ...fields } = d;
      return { ...fields, flags: weaponFlags(d) };
    });
  }

  projectileAt(slot) {
    return this.recordAt(
      this.layout.projectilesOffset,
      "ProjectileTableHeader",
      "ProjectileRecord",
      slot,
    );
  }

  // shot: {frame, id, kind, team, weapon, position, velocity, acceleration, owner, createdFrame}
  writeProjectile(slot, shot, flags) {
    const at = this.projectileAt(slot);
    this.locked(at / 4, () => {
      this.put(at, "ProjectileRecord", {
        frame: shot.frame,
        id: shot.id,
        kind: shot.kind,
        team: shot.team,
        weaponDefId: shot.weapon,
        position: shot.position,
        velocity: shot.velocity,
        acceleration: shot.acceleration,
        ownerId: shot.owner,
        createdFrame: shot.createdFrame,
        flags,
      });
    });
  }

  // A new projectile in the lowest free slot, as the engine side's ProjectileTable; returns the slot.
  addProjectile(shot) {
    const slot = this.slotsUsed.indexOf(0);
    if (slot < 0) return -1;
    this.slotsUsed[slot] = 1;
    this.writeProjectile(slot, shot, RI.ProjectileFlags.Live);
    return slot;
  }

  updateProjectile(slot, shot) {
    const { Live, Corrected } = RI.ProjectileFlags;
    this.writeProjectile(slot, shot, Live | Corrected);
  }

  removeProjectile(slot) {
    const at = this.projectileAt(slot);
    this.locked(at / 4, () => this.put(at, "ProjectileRecord", { kind: 0, flags: 0 }));
    this.slotsUsed[slot] = 0;
  }

  // The table's header for the frame: slots in use, live count.
  endProjectiles() {
    const at = this.layout.projectilesOffset;
    const live = this.slotsUsed.reduce((n, used) => n + used, 0);
    this.put(at, "ProjectileTableHeader", { liveCount: live });
    const inUse = this.wordOf(at, "ProjectileTableHeader", "slotsInUse");
    Atomics.store(this.u32, inUse, this.slotsUsed.lastIndexOf(1) + 1);
  }

  // events: [{frame, type, kind, weapon, position, vector, radius, unit, team, flags, duration}]
  publishEvents(events) {
    const ring = this.layout.eventsOffset;
    const capacity = this.get(ring, "EventRingHeader", "capacity");
    const written = this.get(ring, "EventRingHeader", "written");
    this.put(ring, "EventRingHeader", { reserved: written + events.length });
    events.forEach((e, i) => {
      const at = this.recordAt(ring, "EventRingHeader", "EventRecord", (written + i) % capacity);
      this.put(at, "EventRecord", {
        frame: e.frame,
        type: e.type,
        kind: e.kind,
        weaponDefId: e.weapon,
        position: e.position,
        vector: e.vector ?? [0, 0, 0],
        radius: e.radius ?? 0,
        unitId: e.unit,
        team: e.team ?? RI.NO_TEAM,
        flags: e.flags ?? 0,
        duration: e.duration ?? 0,
        epoch: this.epoch,
      });
    });
    Atomics.store(
      this.u32,
      this.wordOf(ring, "EventRingHeader", "written"),
      written + events.length,
    );
  }

  // ---- icon types and builders ----

  // types: [{flags, size, distance, drawOrder, texCoords: [u0, v0, u1, v1], name, bitmap}], record i for type i
  publishIconTypes(types) {
    const values = (t) => ({
      ...t,
      drawOrder: t.drawOrder ?? 0,
      texCoords: t.texCoords ?? [0, 0, 1, 1],
    });
    this.publishTable(this.layout.iconTypesOffset, "IconTypeRecord", types, values, (_, i) => i);
  }

  // builders: [{builderId, action, targetType, team, nanoPieces: [..], targetId, target: [x, y, z], targetRadius}]
  publishBuilders(frame, builders) {
    const list = this.layout.buildersOffset;
    const count = Math.min(builders.length, this.dims.builderCapacity);
    this.locked(list / 4, () => {
      for (const [i, b] of builders.slice(0, count).entries()) {
        const at = this.recordAt(list, "BuilderListHeader", "BuilderRecord", i);
        this.put(at, "BuilderRecord", {
          ...b,
          nanoPieceCount: b.nanoPieces.length,
          nanoPieces: Array.from(
            { length: RI.MAX_NANO_PIECES },
            (_, k) => b.nanoPieces[k] ?? RI.NO_NANO_PIECE,
          ),
        });
      }
      this.put(list, "BuilderListHeader", { frame, count });
    });
  }

  // ---- features ----

  // defs: [{id, flags, footprintX, footprintZ, height, radius, treeType, name, model, textures}]
  publishFeatureDefs(defs) {
    this.publishTable(this.layout.featureDefsOffset, "FeatureDefRecord", defs, (d) => ({
      ...d,
      treeType: d.treeType ?? 0,
      model: d.model ?? "",
      textures: d.textures ?? ["", ""],
    }));
  }

  featureAt(id) {
    return this.recordAt(this.layout.featuresOffset, "FeatureTableHeader", "FeatureRecord", id);
  }

  // feature: {frame, def, team, position, and heading, orientation or packed (as for units)}
  writeFeature(id, feature) {
    const at = this.featureAt(id);
    const { Live } = RI.FeatureFlags;
    if (this.get(at, "FeatureRecord", "flags") !== Live) this.featuresLive++;
    this.locked(at / 4, () => {
      this.put(at, "FeatureRecord", {
        frame: feature.frame,
        featureDefId: feature.def,
        team: feature.team,
        flags: Live,
        position: feature.position,
        orientation: orientationHalves(feature),
      });
    });
    this.featureWrites++;
    return this.featureEvent(id, RI.FeatureEventFlags.Created);
  }

  removeFeature(id, frame) {
    const at = this.featureAt(id);
    this.locked(at / 4, () => this.put(at, "FeatureRecord", { frame, flags: 0 }));
    this.featuresLive--;
    this.featureWrites++;
    return this.featureEvent(id, RI.FeatureEventFlags.Removed);
  }

  // The event announcing slot `id`'s write (flags: created, removed, or 0: changed).
  featureEvent(id, flags) {
    const at = this.featureAt(id);
    const field = (name, count) => this.get(at, "FeatureRecord", name, count);
    return {
      frame: field("frame"),
      type: RI.EventType.Feature,
      kind: 0,
      weapon: field("featureDefId"),
      position: field("position", 3),
      unit: id,
      team: field("team"),
      flags,
    };
  }

  // The table's header for the frame: live count, writes.
  endFeatures() {
    const at = this.layout.featuresOffset;
    this.put(at, "FeatureTableHeader", { liveCount: this.featuresLive });
    Atomics.store(this.u32, this.wordOf(at, "FeatureTableHeader", "writes"), this.featureWrites);
  }

  // ---- team states, players, the view and details ----

  // states: [{dead, unitCount, metal: {current, ...}, energy: {...}}] by team id
  publishTeamStates(frame, states) {
    const table = this.layout.teamStatesOffset;
    const { Present, Dead } = RI.TeamStateFlags;
    this.locked(table / 4, () => {
      for (const [i, t] of states.entries()) {
        this.put(this.recordAt(table, "TeamStateHeader", "TeamStateRecord", i), "TeamStateRecord", {
          flags: Present | (t.dead ? Dead : 0),
          unitCount: t.unitCount,
          metal: RESOURCES.map((k) => t.metal[k]),
          energy: RESOURCES.map((k) => t.energy[k]),
        });
      }
      this.put(table, "TeamStateHeader", { frame });
    });
  }

  // players: [{id, team, flags (PLAYER_* above PRESENT), cpuUsage, ping, rank, country, name}]
  publishPlayers(players) {
    const values = (p) => ({ ...p, flags: RI.PlayerFlags.Present | p.flags });
    this.publishTable(this.layout.playersOffset, "PlayerRecord", players, values, (_, i) => i);
  }

  // What a renderer writes: a request for an ally team's view (or a unit's details).
  writeViewRequest(sequence, allyTeam) {
    this.put(this.layout.viewRequestOffset, "ViewRequest", { sequence, allyTeam });
  }

  writeDetailsRequest(sequence, unitId) {
    this.put(this.layout.detailsRequestOffset, "DetailsRequest", { sequence, unitId });
  }

  // The view's status, then its parts: flags {id: byte}, grid cells, radar [{id, error}].
  publishView(
    { allyTeam, sinceFrame, requestSequence },
    { frame, flags = {}, grid = null, radar = [] },
  ) {
    const l = this.layout;
    const view = l.viewOffset;
    this.locked(view / 4, () =>
      this.put(view, "ViewStatus", { allyTeam, sinceFrame, requestSequence }),
    );
    const part = (offset, count, write) => {
      const at = view + offset;
      this.locked(at / 4, () => {
        write(at + RI.ViewPartHeader.bytes);
        this.put(at, "ViewPartHeader", { frame, allyTeam, count });
      });
    };
    const entries = Object.entries(flags);
    part(l.view.unitFlags, entries.length, (bytes) => {
      for (const [id, value] of entries) this.bytes[bytes + Number(id)] = value;
    });
    if (grid) part(l.view.grid, 0, (bytes) => this.bytes.set(grid, bytes));
    part(l.view.radar, radar.length, (bytes) => {
      for (const [i, r] of radar.entries())
        this.put(bytes + i * RI.RadarErrorRecord.bytes, "RadarErrorRecord", r);
    });
  }

  // details: {requestSequence, unitId, frame, status, unitDefId, team, flags, health, maxHealth,
  // experience, buildProgress, paralyzeDamage, resources: [4], buildeeId, buildeeDefId,
  // buildeeProgress, commandCount, commands: [{id, options, params: [..]}], rallyCount,
  // rally: [commands], humanName, tooltip, buildPic}
  publishDetails({ commands, rally = [], ...d }) {
    const at = this.layout.detailsOffset;
    this.locked(at / 4, () => {
      this.put(at, "DetailsAnswer", {
        ...d,
        commandsWritten: commands.length,
        rallyWritten: rally.length,
        commands: [...commands, ...rally].map(commandRecord),
      });
    });
  }

  writeOrdersRequest(sequence, unitIds) {
    this.put(this.layout.ordersRequestOffset, "OrdersRequest", {
      sequence,
      count: unitIds.length,
      unitIds,
    });
  }

  // orders: {requestSequence, frame, units: [{unitId, commands, commandCount, rally, rallyCount}
  // or {unitId} for no such unit]}: each unit's records follow the last one's in the pool.
  publishOrders({ requestSequence, frame, units }) {
    const at = this.layout.ordersOffset;
    const pool = [];
    const entries = units.map((u) => {
      const entry = orderEntry(u, pool.length);
      if (u.commands) pool.push(...u.commands, ...u.rally);
      return entry;
    });
    this.locked(at / 4, () =>
      this.put(at, "OrdersAnswer", {
        requestSequence,
        frame,
        count: units.length,
        recordsWritten: pool.length,
        entries,
        pool: pool.map(commandRecord),
      }),
    );
  }

  // ---- team statistics and game events ----

  // statistics: per team {metalUsed, ..., unitsKilled} (missing values 0), each record present.
  publishTeamStatistics(frame, statistics) {
    const table = this.layout.teamStatisticsOffset;
    const header = "TeamStatisticsHeader";
    this.locked(table / 4, () => {
      for (const [i, s] of statistics.entries()) {
        const values = Object.fromEntries(STATISTICS.map((k) => [k, s[k] ?? 0]));
        const at = this.recordAt(table, header, "TeamStatisticsRecord", i);
        this.put(at, "TeamStatisticsRecord", { flags: RI.TeamStatisticsFlags.Present, ...values });
      }
      this.put(table, header, { frame });
    });
  }

  // events: [{frame, kind, team (255: none), allyTeam, def, unitId}], appended as far as they fit.
  appendGameEvents(events) {
    const log = this.layout.gameEventsOffset;
    const header = "GameEventLogHeader";
    this.locked(log / 4, () => {
      const [count, capacity] = [this.get(log, header, "count"), this.get(log, header, "capacity")];
      const stored = Math.min(events.length, capacity - count);
      for (const [i, e] of events.slice(0, stored).entries())
        this.put(this.recordAt(log, header, "GameEventRecord", count + i), "GameEventRecord", e);
      const lost = this.get(log, header, "lost") + events.length - stored;
      this.put(log, header, { count: count + stored, lost });
    });
  }

  // ---- terrain ----

  // rects: [{x1, z1, x2, z2}] of the frame, both ends included; heights: the
  // whole heightmap, from which the rectangles' heights are copied.
  publishTerrain(frame, rects, heights) {
    const log = this.layout.terrainOffset;
    const header = "TerrainLogHeader";
    const width = this.dims.width;
    this.locked(log / 4, () => {
      const written = this.get(log, header, "written");
      const capacity = this.get(log, header, "capacity");
      for (const [i, r] of rects.entries()) {
        for (let z = r.z1; z <= r.z2; z++) {
          const row = heights.slice(z * width + r.x1, z * width + r.x2 + 1);
          this.f32.set(row, AT.heightmap / 4 + z * width + r.x1);
        }
        const at = this.recordAt(log, header, "TerrainChangeRecord", (written + i) % capacity);
        this.put(at, "TerrainChangeRecord", { frame, ...r });
      }
      this.put(log, header, { written: written + rects.length, frame });
    });
  }

  // ---- sound ----

  // items: [{gain, gainMod, pitch, pitchMod, rolloff, maxDist, priority, maxConcurrent,
  // in3d, name, file}], record i + 1 for item i (record 0 is "no sound").
  publishSoundItems(items) {
    const values = ({ in3d, ...fields }) => ({
      ...fields,
      flags: RI.SoundItemFlags.Present | (in3d ? RI.SoundItemFlags.In3d : 0),
    });
    this.publishTable(
      this.layout.soundItemsOffset,
      "SoundItemRecord",
      items,
      values,
      (_, i) => i + 1,
    );
  }
}

// A fraction in 1/FRACTION_SCALE, clamped, as RenderInterfaceOrientation.cpp's PackFraction.
function fraction(value) {
  const clamped = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, Math.fround(value)));
  return Math.round(clamped * RI.FRACTION_SCALE);
}

// The four orientation halves of a unit or feature: `packed` as given, else
// `orientation` (a quaternion) or `heading` (about y) quantised as
// RenderInterfaceOrientation.cpp's Pack.
function orientationHalves({ packed, orientation, heading = 0 }) {
  return packed ?? quantiseQuaternion(orientation ?? headingQuaternion(heading));
}

function headingQuaternion(heading) {
  const half = Math.fround(heading / 2);
  return [0, Math.fround(Math.sin(half)), 0, Math.fround(Math.cos(half))];
}

function quantiseQuaternion(q) {
  const length = Math.hypot(...q);
  const sign = q[3] < 0 ? -1 : 1;
  return q.map((v) =>
    Math.round(Math.min(1, Math.max(-1, (sign * v) / length)) * RI.ORIENTATION_SCALE),
  );
}

// A piece record's values, as RenderInterfacePieces.cpp's Quantise makes them.
function quantisedPiece({ translation, rotation, visible = true }) {
  let clamped = false;
  const t = translation.map((value) => {
    const steps = Math.round(value / RI.PIECE_TRANSLATION_STEP);
    if (Math.abs(steps) <= 32767) return steps;
    clamped = true;
    return Number.isNaN(steps) ? 0 : Math.sign(steps) * 32767;
  });
  const r = rotation.map((radians) => {
    const steps = Math.round(Math.fround(radians) / ANGLE_STEP);
    return Number.isFinite(steps) ? ((((steps % 65536) + 65536) % 65536) << 16) >> 16 : 0;
  });
  const { Hidden, Clamped } = RI.PieceFlags;
  return { translation: t, rotation: r, flags: (visible ? 0 : Hidden) | (clamped ? Clamped : 0) };
}

function weaponFlags({ harmless, nuclear, model }) {
  const { Present, Harmless, Nuclear, Model } = RI.WeaponFlags;
  return Present | (harmless ? Harmless : 0) | (nuclear ? Nuclear : 0) | (model ? Model : 0);
}
