import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesByOwner, type HeapSnapshot, isOwnerName } from "./heap-owners.ts";

const NODE_TYPES = ["hidden", "object", "native", "synthetic"];
const EDGE_TYPES = ["property", "weak"];

interface Node {
  type: string;
  name: string;
  size: number;
  edges: [to: number, type?: string][];
}

// A snapshot in V8's layout from a list of nodes (node 0 is the root).
function snapshotOf(nodes: Node[]): HeapSnapshot {
  const strings: string[] = [];
  const str = (s: string) => (strings.includes(s) ? strings.indexOf(s) : strings.push(s) - 1);
  return {
    snapshot: {
      meta: {
        node_fields: ["type", "name", "id", "self_size", "edge_count"],
        node_types: [NODE_TYPES],
        edge_fields: ["type", "name_or_index", "to_node"],
        edge_types: [EDGE_TYPES],
      },
    },
    nodes: nodes.flatMap((n, i) => [
      NODE_TYPES.indexOf(n.type),
      str(n.name),
      i,
      n.size,
      n.edges.length,
    ]),
    edges: nodes.flatMap((n) =>
      n.edges.flatMap(([to, type]) => [EDGE_TYPES.indexOf(type ?? "property"), 0, to * 5]),
    ),
    strings,
  };
}

const node = (type: string, name: string, size: number, ...edges: Node["edges"]): Node => ({
  type,
  name,
  size,
  edges,
});

test("bytes are charged to the nearest owning class that dominates them", () => {
  const snapshot = snapshotOf([
    node("synthetic", "(root)", 0, [1], [5]),
    node("object", "StreamPlayer", 100, [2]),
    node("object", "ArrayBuffer", 50, [3]),
    node("native", "system / JSArrayBufferData", 1000),
    node("object", "Map", 10),
    node("object", "Object", 7, [4], [2, "weak"]),
  ]);
  const owners = bytesByOwner(snapshot);
  assert.deepEqual(owners[0], { owner: "StreamPlayer", bytes: 1150, arrayBufferBytes: 1000 });
  assert.deepEqual(owners[1], { owner: "(other)", bytes: 17, arrayBufferBytes: 0 });
});

test("what two owners share is charged to what dominates both", () => {
  const snapshot = snapshotOf([
    node("synthetic", "(root)", 0, [1], [2]),
    node("object", "Viewer", 1, [3]),
    node("object", "StreamPlayer", 2, [3]),
    node("object", "ArrayBuffer", 40),
  ]);
  const byName = new Map(bytesByOwner(snapshot).map((o) => [o.owner, o.bytes]));
  assert.equal(byName.get("(other)"), 40);
  assert.equal(byName.get("Viewer"), 1);
});

test("the language's and the browser's own classes are not owners", () => {
  assert.equal(isOwnerName("UnitMirror"), true);
  for (const name of ["Map", "Uint8Array", "Float32Array", "Window", "GPUBuffer", "(closure)"])
    assert.equal(isOwnerName(name), false, name);
});
