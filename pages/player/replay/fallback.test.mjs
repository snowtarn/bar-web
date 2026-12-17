import assert from "node:assert/strict";
import { test } from "node:test";
import { fallbackSummary, installFallback } from "./fallback.mjs";

const MD5 = "ab0123456789abcdef0123456789abcd";
const entry = { path: `pool/ab/${MD5.slice(2)}.gz`, md5: MD5 };
const NAME = `${MD5.slice(2)}.gz`;

// WORKERFS's nodes as far as the hook uses them: a tree of {name, parent, children, bytes}.
function fakeModule() {
  const root = { name: "content", path: "/content", children: {} };
  const created = [];
  class ErrnoError extends Error {
    constructor(errno) {
      super(`errno ${errno}`);
      this.errno = errno;
    }
  }
  const WORKERFS = {
    node_ops: {
      lookup(parent, name) {
        if (parent.children[name]) return parent.children[name];
        throw new ErrnoError(44);
      },
    },
    createNode(parent, name, mode, _dev, contents) {
      const node = { name, path: `${parent.path}/${name}`, children: {}, mode, contents };
      parent.children[name] = node;
      created.push(node.path);
      return node;
    },
  };
  return { module: { FS: { getPath: (n) => n.path, ErrnoError }, WORKERFS }, root, created };
}

function install({ bytes = new Uint8Array([1, 2, 3]), fail = null } = {}) {
  const { module, root, created } = fakeModule();
  const calls = [];
  const failed = [];
  const fallback = installFallback(module, {
    entries: new Map([[MD5, entry]]),
    fetchFile: (e) => {
      calls.push(e.path);
      if (fail) throw fail;
      return bytes;
    },
    onFailure: (error, e) => failed.push([error.message, e.path]),
  });
  // Emscripten's FS asks the node_ops only for names it does not know yet.
  const lookup = (parent, name) =>
    parent.children[name] ?? module.WORKERFS.node_ops.lookup(parent, name);
  return { module, root, created, calls, failed, fallback, lookup };
}

test("looking up a pool file of the package that is not there fetches it and makes the node", () => {
  const { root, lookup, calls, created } = install();
  const pool = lookup(root, "pool");
  const dir = lookup(pool, "ab");
  const node = lookup(dir, NAME);
  assert.deepEqual(calls, [entry.path]);
  assert.equal(node.contents.size, 3);
  assert.deepEqual(created, ["/content/pool", "/content/pool/ab", `/content/pool/ab/${NAME}`]);
});

test("the second lookup finds the node WORKERFS keeps; nothing is fetched twice", () => {
  const { root, lookup, calls } = install();
  const dir = lookup(lookup(root, "pool"), "ab");
  const node = lookup(dir, NAME);
  assert.equal(lookup(dir, NAME), node);
  assert.equal(calls.length, 1);
});

test("a name that is no pool file of the package stays not found, with no download", () => {
  const { root, lookup, calls } = install();
  const dir = lookup(lookup(root, "pool"), "ab");
  assert.throws(() => lookup(dir, `${"0".repeat(30)}.gz`), { errno: 44 });
  assert.throws(() => lookup(dir, "notes.txt"), { errno: 44 });
  assert.throws(() => lookup(root, "elsewhere"), { errno: 44 });
  assert.deepEqual(calls, []);
});

test("a file that cannot be fetched is reported with its name and not found", () => {
  const error = Object.assign(new Error("pool/ab/x.gz: HTTP 404"), { step: "downloading" });
  const { root, lookup, failed, fallback } = install({ fail: error });
  const dir = lookup(lookup(root, "pool"), "ab");
  assert.throws(() => lookup(dir, NAME), { errno: 44 });
  assert.deepEqual(failed, [["pool/ab/x.gz: HTTP 404", entry.path]]);
  assert.equal(fallback.report().failures[0].path, entry.path);
});

test("the report says what was fetched and how long it took", () => {
  const { root, lookup, fallback } = install();
  lookup(lookup(lookup(root, "pool"), "ab"), NAME);
  const summary = fallbackSummary(fallback.report());
  assert.equal(summary.count, 1);
  assert.equal(summary.bytes, 3);
  assert.equal(summary.files[0].path, entry.path);
  assert.deepEqual(summary.failures, []);
});
