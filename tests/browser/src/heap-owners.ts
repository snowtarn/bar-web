// A V8 heap snapshot (DevTools' HeapProfiler.takeHeapSnapshot, the
// .heapsnapshot JSON) summarised by owner: every object is charged to the
// nearest object that dominates it (every path from the roots to it passes
// through that object) and is an instance of a named class, such as the stream
// player's StreamPlayer or the renderer's UnitMirror. ArrayBuffers' bytes are
// in the snapshot as their backing store's own node, so they are charged too.
// What no class owns (module scope, the browser's own objects) is "(other)".

export interface HeapSnapshot {
  snapshot: {
    meta: {
      node_fields: string[];
      node_types: [string[], ...unknown[]];
      edge_fields: string[];
      edge_types: [string[], ...unknown[]];
    };
  };
  nodes: number[];
  edges: number[];
  strings: string[];
}

export interface OwnerBytes {
  owner: string;
  bytes: number; // everything it is charged with
  arrayBufferBytes: number; // of which ArrayBuffers' backing stores
}

// Constructors of the language and the browser: never owners themselves.
const NOT_OWNERS =
  /^(Object|Array|Map|Set|WeakMap|WeakSet|WeakRef|Promise|Error|Date|RegExp|Function|ArrayBuffer|SharedArrayBuffer|DataView|(Big)?(Int|Uint|Float)(8|16|32|64)(Clamped)?Array|Window|Navigator|Document|Performance.*|HTML.*|SVG.*|CSS.*|GPU.*|Event.*|Message.*|Worker.*|DedicatedWorkerGlobalScope|Text(En|De)coder|Response|Request|Headers|ReadableStream.*|Blob|URL.*|AbortController|AbortSignal|Intl.*)$/;
const OWNER_NAME = /^[A-Z][A-Za-z0-9_]*$/;
const BACKING_STORE = "system / JSArrayBufferData";

export function isOwnerName(name: string): boolean {
  return OWNER_NAME.test(name) && !NOT_OWNERS.test(name);
}

interface Graph {
  count: number;
  firstEdge: Int32Array; // per node, its first edge's index in `targets`; count + 1 entries
  targets: Int32Array; // node index of each strong edge's target
  type: (n: number) => string;
  name: (n: number) => string;
  size: Float64Array;
}

function graphOf(s: HeapSnapshot): Graph {
  const m = s.snapshot.meta;
  const nf = m.node_fields.length;
  const ef = m.edge_fields.length;
  const count = s.nodes.length / nf;
  const [typeAt, nameAt, sizeAt, edgesAt] = ["type", "name", "self_size", "edge_count"].map((f) =>
    m.node_fields.indexOf(f),
  ) as [number, number, number, number];
  const [edgeTypeAt, toAt] = ["type", "to_node"].map((f) => m.edge_fields.indexOf(f)) as [
    number,
    number,
  ];
  const weak = m.edge_types[0].indexOf("weak");
  const firstEdge = new Int32Array(count + 1);
  const targets: number[] = [];
  const size = new Float64Array(count);
  let e = 0;
  for (let n = 0; n < count; n++) {
    firstEdge[n] = targets.length;
    size[n] = s.nodes[n * nf + sizeAt] as number;
    for (let k = s.nodes[n * nf + edgesAt] as number; k > 0; k--, e += ef)
      if (s.edges[e + edgeTypeAt] !== weak) targets.push((s.edges[e + toAt] as number) / nf);
  }
  firstEdge[count] = targets.length;
  return {
    count,
    firstEdge,
    targets: Int32Array.from(targets),
    type: (n) => m.node_types[0][s.nodes[n * nf + typeAt] as number] ?? "?",
    name: (n) => s.strings[s.nodes[n * nf + nameAt] as number] ?? "",
    size,
  };
}

// Nodes reachable from the root (node 0) in reverse postorder.
function reversePostorder(g: Graph): Int32Array {
  const order: number[] = [];
  const seen = new Uint8Array(g.count);
  const stack = [0];
  const next = new Int32Array(g.count); // per node, the next edge to follow
  seen[0] = 1;
  next[0] = g.firstEdge[0] as number;
  while (stack.length > 0) {
    const n = stack[stack.length - 1] as number;
    if ((next[n] as number) < (g.firstEdge[n + 1] as number)) {
      const t = g.targets[next[n]++] as number;
      if (seen[t]) continue;
      seen[t] = 1;
      next[t] = g.firstEdge[t] as number;
      stack.push(t);
    } else {
      order.push(stack.pop() as number);
    }
  }
  return Int32Array.from(order.reverse());
}

// Each reachable node's immediate dominator (Cooper, Harvey and Kennedy's
// iterative algorithm); -1 for unreachable nodes, 0 for the root itself.
function dominators(g: Graph): { idom: Int32Array; order: Int32Array } {
  const order = reversePostorder(g);
  const rank = new Int32Array(g.count).fill(-1);
  order.forEach((n, i) => {
    rank[n] = i;
  });
  const preds: number[][] = Array.from({ length: g.count }, () => []);
  for (const n of order)
    for (let e = g.firstEdge[n] as number; e < (g.firstEdge[n + 1] as number); e++)
      preds[g.targets[e] as number]?.push(n);
  const idom = new Int32Array(g.count).fill(-1);
  idom[0] = 0;
  const intersect = (a: number, b: number) => {
    let x = a;
    let y = b;
    while (x !== y) {
      while ((rank[x] as number) > (rank[y] as number)) x = idom[x] as number;
      while ((rank[y] as number) > (rank[x] as number)) y = idom[y] as number;
    }
    return x;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 1; i < order.length; i++) {
      const n = order[i] as number;
      let d = -1;
      for (const p of preds[n] as number[]) if (idom[p] !== -1) d = d === -1 ? p : intersect(p, d);
      if (d !== -1 && idom[n] !== d) {
        idom[n] = d;
        changed = true;
      }
    }
  }
  return { idom, order };
}

// Bytes by owning class, largest first.
export function bytesByOwner(s: HeapSnapshot): OwnerBytes[] {
  const g = graphOf(s);
  const { idom, order } = dominators(g);
  const owner = new Int32Array(g.count).fill(-1);
  const totals = new Map<string, OwnerBytes>();
  for (const n of order) {
    const named = n !== 0 && g.type(n) === "object" && isOwnerName(g.name(n));
    owner[n] = named ? n : n === 0 ? -1 : (owner[idom[n] as number] as number);
    const key = owner[n] === -1 ? "(other)" : g.name(owner[n] as number);
    const t = totals.get(key) ?? { owner: key, bytes: 0, arrayBufferBytes: 0 };
    t.bytes += g.size[n] as number;
    if (g.type(n) === "native" && g.name(n) === BACKING_STORE)
      t.arrayBufferBytes += g.size[n] as number;
    totals.set(key, t);
  }
  return [...totals.values()].sort((a, b) => b.bytes - a.bytes);
}
