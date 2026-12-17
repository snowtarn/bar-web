import assert from "node:assert/strict";
import { test } from "node:test";
import { loadGround, splatNormals } from "./ground-textures.mjs";

// A DDS file of one DXT5 level, `size` texels a side, every block the same.
function dxt5(size) {
  const blocks = (size / 4) ** 2;
  const bytes = new Uint8Array(128 + blocks * 16);
  const view = new DataView(bytes.buffer);
  bytes.set([0x44, 0x44, 0x53, 0x20]); // "DDS "
  view.setUint32(4, 124, true);
  view.setUint32(8, 0x1007, true);
  view.setUint32(12, size, true); // height
  view.setUint32(16, size, true); // width
  view.setUint32(76, 32, true);
  view.setUint32(80, 0x4, true); // a fourCC
  bytes.set([0x44, 0x58, 0x54, 0x35], 84); // "DXT5"
  view.setUint32(108, 0x1000, true);
  for (let b = 0; b < blocks; b++) {
    const at = 128 + b * 16;
    bytes.set([255, 255], at); // alpha 255
    view.setUint16(at + 8, 0x8410, true); // colour 0: a middle grey, indices 0
    view.setUint16(at + 10, 0x8410, true);
  }
  return bytes;
}

test("splat normals in DDS files are decoded and brought to the smallest one's size", async () => {
  const files = [8, 4, 4, 4].map((size, i) => ({ bytes: dxt5(size), path: `maps/n${i}.dds` }));
  const textures = await splatNormals(files);
  assert.equal(textures.length, 4);
  for (const t of textures) {
    assert.equal(t.format, "rgba8unorm");
    assert.equal(t.levels[0].width, 4);
    const [r, g, b, a] = t.levels[0].data;
    assert.deepEqual([r, g, b, a], [132, 130, 132, 255]); // 0x8410 as 8-bit channels
  }
});

// A viewer holding a ground record that names only the specular texture, and the
// paths `read` was asked for.
function groundWithSpecular(path) {
  const record = {
    splatDistrTex: "",
    blendNormalsTex: "",
    splatDetailNormalTex: [],
    specularTex: path,
  };
  const asked = [];
  const viewer = { groundRecord: () => record, setGround: (ground) => (viewer.ground = ground) };
  const read = async (requested) => {
    asked.push(requested);
    return dxt5(8);
  };
  return { viewer, read, asked };
}

const load = ({ viewer, read }, options) =>
  loadGround(viewer, { tileFiles: [] }, read, { bc: false, maxSize: 2048, ...options });

test("the specular texture is read and used where it is on", async () => {
  const ground = groundWithSpecular("maps/x_specular.dds");
  await load(ground, { specular: true });
  assert.deepEqual(ground.asked, ["maps/x_specular.dds"]);
  assert.equal(ground.viewer.ground.specular.levels[0].width, 8);
});

test("nothing is requested for the specular texture where it is off", async () => {
  const ground = groundWithSpecular("maps/x_specular.dds");
  const { used } = await load(ground, { specular: false });
  assert.deepEqual(ground.asked, []);
  assert.equal(ground.viewer.ground.specular, null);
  assert.ok(used.specular.skipped);
});

test("a specular texture with no level small enough is left out", async () => {
  const ground = groundWithSpecular("maps/x_specular.dds");
  const { used } = await load(ground, { specular: true, maxSize: 4 });
  assert.equal(ground.viewer.ground.specular, null);
  assert.ok(used.specular.skipped);
});
