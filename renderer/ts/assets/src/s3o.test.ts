import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AssetError } from "./errors.ts";
import { readS3o } from "./s3o.ts";
import { buildS3o, type PieceSpec } from "./testing/fixtures.ts";
import { rejectsEveryPrefix, survivesCorruptedBytes } from "./testing/robustness.ts";

const vertex = (x: number, u = 0) => [x, 0, 0, 0, 1, 0, u, 0.5];

const TRIANGLE: PieceSpec = {
  name: "base",
  vertices: [vertex(0), vertex(1, 1), vertex(2, 2)],
  indices: [0, 1, 2],
};

const withIndices = (primitive: number, indices: number[], count = 4): PieceSpec => ({
  name: "p",
  primitive,
  vertices: Array.from({ length: count }, (_, i) => vertex(i)),
  indices,
});

describe("readS3o", () => {
  it("reads the piece tree with names, offsets and parents", () => {
    const model = readS3o(
      buildS3o({
        root: {
          name: "base",
          children: [
            { name: "turret", offset: [1, 2, 3], children: [{ name: "barrel" }] },
            { name: "wheel" },
          ],
        },
      }),
    );
    assert.deepEqual(
      model.pieces.map((p) => [p.name, p.parent, p.children]),
      [
        ["base", -1, [1, 3]],
        ["turret", 0, [2]],
        ["barrel", 1, []],
        ["wheel", 0, []],
      ],
    );
    assert.deepEqual(model.pieces[1]?.offset, [1, 2, 3]);
  });

  it("reads the header values and the two texture names", () => {
    const model = readS3o(
      buildS3o({
        root: { name: "base" },
        textures: ["arm_color.dds", "arm_other.dds"],
        radius: 7,
        height: 9,
        mid: [1, 2, 3],
      }),
    );
    assert.deepEqual(model.textures, ["arm_color.dds", "arm_other.dds"]);
    assert.deepEqual([model.radius, model.height, model.mid], [7, 9, [1, 2, 3]]);
  });

  it("leaves absent texture names empty", () => {
    assert.deepEqual(readS3o(buildS3o({ root: { name: "base" } })).textures, ["", ""]);
  });

  it("reads vertices as position, normal, texture coordinates", () => {
    const model = readS3o(buildS3o({ root: TRIANGLE }));
    assert.deepEqual([...model.vertices.subarray(8, 16)], vertex(1, 1));
    assert.equal(model.vertices.length, 3 * 8);
  });

  it("puts all pieces in one vertex buffer and offsets each piece's indices", () => {
    const model = readS3o(
      buildS3o({ root: { ...TRIANGLE, children: [{ ...TRIANGLE, name: "child" }] } }),
    );
    assert.deepEqual([...model.indices], [0, 1, 2, 3, 4, 5]);
    const child = model.pieces[1];
    assert.deepEqual(
      [child?.firstVertex, child?.vertexCount, child?.firstIndex, child?.indexCount],
      [3, 3, 3, 3],
    );
  });

  it("splits quads into two triangles", () => {
    const model = readS3o(buildS3o({ root: withIndices(2, [0, 1, 2, 3]) }));
    assert.deepEqual([...model.indices], [0, 1, 2, 0, 2, 3]);
    assert.equal(model.pieces[0]?.primitiveType, "quads");
  });

  it("turns strips into triangles and skips restart markers", () => {
    const model = readS3o(buildS3o({ root: withIndices(1, [0, 1, 2, 3, 0xffffffff, 0, 1, 2]) }));
    assert.deepEqual([...model.indices], [0, 1, 2, 1, 2, 3, 0, 1, 2]);
  });

  it("zeroes normals that are not finite", () => {
    const bad = [0, 0, 0, Number.NaN, Number.POSITIVE_INFINITY, 1, 0, 0];
    const model = readS3o(buildS3o({ root: { name: "p", vertices: [bad] } }));
    assert.deepEqual([...model.vertices.subarray(3, 6)], [0, 0, 1]);
  });

  it("rejects a bad magic number", () => {
    const bytes = buildS3o({ root: { name: "base" } });
    bytes[0] = 0x58;
    assert.throws(() => readS3o(bytes), AssetError);
  });

  it("rejects a piece reached twice", () => {
    const bytes = buildS3o({ root: { name: "base", children: [{ name: "a" }] } });
    const view = new DataView(bytes.buffer);
    const root = view.getInt32(36, true);
    // The child table is the last four bytes: point it back at the root.
    view.setInt32(bytes.length - 4, root, true);
    assert.throws(() => readS3o(bytes), /reached twice/);
  });

  it("rejects an index past the vertex count", () => {
    const bytes = buildS3o({ root: withIndices(0, [0, 1, 9], 3) });
    assert.throws(() => readS3o(bytes), /out of range/);
  });

  it("rejects an index count that does not fit the primitive type", () => {
    assert.throws(() => readS3o(buildS3o({ root: withIndices(0, [0, 1], 3) })), AssetError);
    assert.throws(() => readS3o(buildS3o({ root: withIndices(2, [0, 1, 2], 3) })), AssetError);
  });

  it("rejects an unknown primitive type", () => {
    assert.throws(() => readS3o(buildS3o({ root: withIndices(7, [0, 1, 2]) })), /primitive/);
  });

  it("rejects a vertex count larger than the file", () => {
    const bytes = buildS3o({ root: TRIANGLE });
    const root = new DataView(bytes.buffer).getInt32(36, true);
    new DataView(bytes.buffer).setInt32(root + 12, 0x7fffffff, true);
    assert.throws(() => readS3o(bytes), AssetError);
  });

  it("rejects a negative child count", () => {
    const bytes = buildS3o({ root: { name: "base" } });
    const root = new DataView(bytes.buffer).getInt32(36, true);
    new DataView(bytes.buffer).setInt32(root + 4, -1, true);
    assert.throws(() => readS3o(bytes), /negative/);
  });

  it("rejects an unterminated texture name", () => {
    const bytes = buildS3o({ root: { name: "base" }, textures: ["abc", ""] });
    assert.throws(() => readS3o(bytes.subarray(0, bytes.length - 1)), /not terminated/);
  });

  it("rejects every truncation of a model with geometry and children", () => {
    const bytes = buildS3o({
      root: { ...TRIANGLE, children: [{ ...TRIANGLE, name: "child" }] },
      textures: ["a.dds", "b.dds"],
    });
    rejectsEveryPrefix(readS3o, bytes);
  });

  it("survives any single corrupted byte", () => {
    const bytes = buildS3o({ root: { ...TRIANGLE, children: [{ name: "child" }] } });
    survivesCorruptedBytes(readS3o, bytes);
  });
});
