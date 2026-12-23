// A directory in memory with the methods of the origin private file system that the content store
// uses (opfs-cache.mjs). Its contents are a plain tree of Files, {files, dirs}: posting the tree to
// another worker copies no bytes.

export const emptyTree = () => ({ files: new Map(), dirs: new Map() });

const notFound = (name) => new DOMException(`${name} not found`, "NotFoundError");

function entry(map, name, create, make) {
  if (!map.has(name)) {
    if (!create) throw notFound(name);
    map.set(name, make());
  }
  return map.get(name);
}

// Written from the start on, as the store does. The file is there once closed.
function writer(files, name) {
  const chunks = [];
  return {
    truncate() {
      chunks.length = 0;
    },
    write(chunk) {
      chunks.push(chunk);
      return chunk.length;
    },
    flush() {},
    close: () => files.set(name, new File(chunks, name)),
  };
}

function fileHandle(files, name) {
  return {
    kind: "file",
    name,
    getFile: async () => files.get(name),
    createSyncAccessHandle: async () => writer(files, name),
    async move(directory, newName) {
      directory.tree.files.set(newName, files.get(name));
      files.delete(name);
    },
  };
}

export function memoryDirectory(tree = emptyTree(), name = "") {
  const { files, dirs } = tree;
  const handles = () => [
    ...[...files.keys()].map((key) => fileHandle(files, key)),
    ...[...dirs].map(([key, dir]) => memoryDirectory(dir, key)),
  ];
  return {
    kind: "directory",
    name,
    tree,
    getDirectoryHandle: async (key, { create = false } = {}) =>
      memoryDirectory(entry(dirs, key, create, emptyTree), key),
    async getFileHandle(key, { create = false } = {}) {
      entry(files, key, create, () => new File([], key));
      return fileHandle(files, key);
    },
    async removeEntry(key) {
      if (!files.delete(key) && !dirs.delete(key)) throw notFound(key);
    },
    async *keys() {
      for (const handle of handles()) yield handle.name;
    },
    async *entries() {
      for (const handle of handles()) yield [handle.name, handle];
    },
  };
}
