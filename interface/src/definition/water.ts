// The map's water: the terms the engine draws it with (`CWaterRendering`, from
// the map's `water` block), written once with the map.
import { f32, flags, type Item, record, reserved, section, u32 } from "../schema.ts";

export const water: Item[] = [
  section("Water"),
  flags("WaterFlags", "WATER_", "u32", "The water record's `flags`.", [
    ["Present", 1, "the record holds the map's water (0 before the map is published)"],
  ]),
  record(
    "WaterRecord",
    128,
    "The map's water as the engine draws it (`CWaterRendering` after `Init`, from the map's mapinfo.lua `water` block, the engine's defaults where it sets none). Written once, with the map description. The sea floor under water is the base colour less `absorb` for every elmo of depth, at least the minimum colour (`SMFFragProg.glsl`); the surface mixes the surface colour, the reflection by `fresnelMin + fresnelMax (1 - cos)^fresnelPower` and the sun's highlight (`BumpWaterFS.glsl`).",
    [
      u32("flags", "", { flags: "WaterFlags" }),
      f32("absorb", "`absorb`: sea floor colour lost per elmo of depth", { count: 3 }),
      f32("baseColour", "`baseColor`: sea floor colour at the surface", { count: 3 }),
      f32("minColour", "`minColor`: sea floor colour at most depth", { count: 3 }),
      f32("surfaceAlpha", "`surfaceAlpha`: share of the surface colour"),
      f32("ambientFactor", "`ambientFactor`: ambient light on the surface"),
      f32("specularColour", "`specularColor`: the sun's highlight", { count: 3 }),
      f32("specularFactor", "`specularFactor`"),
      f32("specularPower", "`specularPower`"),
      f32("fresnelMin", "`fresnelMin`: reflection looking straight down"),
      f32("fresnelMax", "`fresnelMax`"),
      f32("fresnelPower", "`fresnelPower`"),
      reserved(12),
    ],
  ),
];
