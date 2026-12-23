import assert from "node:assert/strict";
import { test } from "node:test";
import { FieldTypes, Records } from "../../../scene/dist/interface.js";
import { ONE_RECORDS, TYPE_TABLES } from "./start-tables.ts";

const RECORD_OF: Record<string, keyof typeof Records> = {
  unitType: "UnitDefRecord",
  teamInfo: "TeamRecord",
  weaponType: "WeaponDefRecord",
  featureType: "FeatureDefRecord",
  icon: "IconTypeRecord",
  soundType: "SoundItemRecord",
  map: "MapInfoRecord",
  light: "LightingRecord",
  groundLook: "GroundRecord",
  water: "WaterRecord",
};

for (const table of [...TYPE_TABLES, ...ONE_RECORDS])
  test(`every field of the interface that a recording can fill has a column: ${table.name}`, () => {
    const record = RECORD_OF[table.name] as keyof typeof Records;
    const offsets = Records[record] as Record<string, number>;
    const written = new Set(table.fields.map((f) => f.at));
    const left = Object.keys(FieldTypes[record]).filter(
      (name) => name !== "id" && !written.has(offsets[name] as number),
    );
    assert.deepEqual(left, []);
  });
