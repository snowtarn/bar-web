import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AssetList,
  chooseVariant,
  families,
  originalHash,
  type PhoneSet,
  type PhoneTexture,
  type PhoneVariant,
  type Support,
  withPhoneVariants,
} from "./phone-set.ts";
import type { TextureFormat } from "./texture.ts";

const variant = (format: TextureFormat, size: "full" | "half"): PhoneVariant => ({
  format,
  size,
  width: size === "full" ? 64 : 32,
  height: size === "full" ? 64 : 32,
  layers: 1,
  levels: 7,
  url: `sha256/aa/${format}-${size}.gz`,
  bytes: 100,
  gpuBytes: 1000,
});

const UNIT: PhoneTexture = {
  path: "unittextures/arm_color.dds",
  kind: "unit",
  variants: [
    variant("astc-8x8-unorm", "full"),
    variant("astc-8x8-unorm", "half"),
    variant("etc2-rgba8unorm", "half"),
  ],
};

const device = (bc: boolean, astc: boolean, etc2: boolean): Support => ({ bc, astc, etc2 });
const PHONE = device(false, true, true);
const ETC2_ONLY = device(false, false, true);
const DESKTOP = device(true, true, true);
const OLD = device(false, false, false);

const formatOf = (v: PhoneVariant | null) => (v ? `${v.format} ${v.size}` : null);

test("auto takes BC where the device has it, else ASTC, else ETC2, else the original", () => {
  const half = { path: "auto", size: "half" } as const;
  assert.equal(formatOf(chooseVariant(UNIT, DESKTOP, half)), null);
  assert.equal(formatOf(chooseVariant(UNIT, PHONE, half)), "astc-8x8-unorm half");
  assert.equal(formatOf(chooseVariant(UNIT, ETC2_ONLY, half)), "etc2-rgba8unorm half");
  assert.equal(formatOf(chooseVariant(UNIT, OLD, half)), null);
});

test("a forced format is taken even with BC, and only if the device has it", () => {
  assert.equal(
    formatOf(chooseVariant(UNIT, DESKTOP, { path: "etc2", size: "half" })),
    "etc2-rgba8unorm half",
  );
  assert.equal(formatOf(chooseVariant(UNIT, ETC2_ONLY, { path: "astc", size: "half" })), null);
  assert.deepEqual(families("bc", PHONE), []);
  assert.deepEqual(families("decode", PHONE), []);
});

test("the size asked for, else whichever size there is", () => {
  assert.equal(
    formatOf(chooseVariant(UNIT, PHONE, { path: "astc", size: "full" })),
    "astc-8x8-unorm full",
  );
  assert.equal(
    formatOf(chooseVariant(UNIT, ETC2_ONLY, { path: "etc2", size: "full" })),
    "etc2-rgba8unorm half",
  );
});

// UNIT's variants as a texture of another kind.
const asKind = (kind: PhoneTexture["kind"]): PhoneTexture => ({ ...UNIT, kind });

test("the minimap is taken at full size, the tile pages at their own size", () => {
  const half = { path: "astc", size: "half" } as const;
  assert.equal(formatOf(chooseVariant(asKind("minimap"), PHONE, half)), "astc-8x8-unorm full");
  assert.equal(formatOf(chooseVariant(asKind("tiles"), PHONE, half)), "astc-8x8-unorm half");
  const fullGround = { ...half, ground: { size: "full" } } as const;
  assert.equal(formatOf(chooseVariant(asKind("tiles"), PHONE, fullGround)), "astc-8x8-unorm full");
  assert.equal(
    formatOf(chooseVariant(asKind("specular"), PHONE, fullGround)),
    "astc-8x8-unorm full",
  );
  assert.equal(formatOf(chooseVariant(asKind("unit"), PHONE, fullGround)), "astc-8x8-unorm half");
});

test("the craters' atlases are taken at full size", () => {
  const half = { path: "auto", size: "half" } as const;
  assert.equal(formatOf(chooseVariant(asKind("decal"), PHONE, half)), "astc-8x8-unorm full");
});

test("phone takes the phone set's formats even where the device has BC, for the ground alone", () => {
  assert.deepEqual(families("phone", DESKTOP), ["astc", "etc2"]);
  assert.deepEqual(families("phone", OLD), []);
  const reduced = { path: "auto", size: "half", ground: { path: "phone" } } as const;
  assert.equal(formatOf(chooseVariant(asKind("tiles"), DESKTOP, reduced)), "astc-8x8-unorm half");
  assert.equal(formatOf(chooseVariant(asKind("unit"), DESKTOP, reduced)), null);
});

test("a store url's hash is the file name without .gz", () => {
  assert.equal(originalHash("pool/0e/ed08587a3e.gz"), "ed08587a3e");
  assert.equal(originalHash("sha256/4d/4d29b5.gz"), "4d29b5");
});

const LIST: AssetList = {
  game: "g",
  files: [
    { path: "unittextures/arm_color.dds", url: "pool/0e/c0.gz", bytes: 5, group: "models" },
    { path: "objects3d/armpw.s3o", url: "pool/11/m1.gz", bytes: 6, group: "models" },
    { path: "maps/m.smf", url: "sha256/12/smf.gz", bytes: 7, group: "map" },
  ],
};

const SET: PhoneSet = {
  format: "bar-phone-textures",
  version: 1,
  encoders: {},
  textures: {
    c0: UNIT,
    smf: { path: "maps/m.smf", kind: "minimap", variants: [variant("astc-8x8-unorm", "full")] },
  },
};

test("chosen variants take their originals' entries; a minimap's is listed beside its SMF", () => {
  const { list, chosen } = withPhoneVariants(LIST, SET, PHONE, { path: "auto", size: "full" });
  assert.deepEqual(
    list.files.map((f) => [f.path, f.url]),
    [
      ["unittextures/arm_color.dds", "sha256/aa/astc-8x8-unorm-full.gz"],
      ["objects3d/armpw.s3o", "pool/11/m1.gz"],
      ["maps/m.smf", "sha256/12/smf.gz"],
      ["maps/m.smf#minimap", "sha256/aa/astc-8x8-unorm-full.gz"],
    ],
  );
  assert.deepEqual([...chosen.keys()], ["unittextures/arm_color.dds", "maps/m.smf#minimap"]);
  assert.equal(list.game, "g");
});

test("with BC the list is left as it is", () => {
  const { list, chosen } = withPhoneVariants(LIST, SET, DESKTOP, { path: "auto", size: "full" });
  assert.deepEqual(list.files, LIST.files);
  assert.equal(chosen.size, 0);
});
