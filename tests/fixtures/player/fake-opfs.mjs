// A directory in memory with the shape of OPFS's (FileSystemDirectoryHandle, file
// handles, synchronous access handles), for tests that run in Node.

function notFound(name) {
  return new DOMException(`${name} not found`, "NotFoundError");
}

function fileHandle(file, { parent, name, withMove }) {
  const handle = {
    kind: "file",
    name,
    getFile: async () =>
      new File([file.bytes.slice()], name, { lastModified: file.modified ?? Date.now() }),
    createSyncAccessHandle: async () => {
      if (file.locked)
        throw new DOMException("the file is open elsewhere", "NoModificationAllowedError");
      file.locked = true;
      return syncAccessHandle(file);
    },
  };
  if (withMove) {
    handle.move = async (target, newName) => {
      if (file.locked)
        throw new DOMException("the file is open elsewhere", "NoModificationAllowedError");
      parent.files.delete(name);
      target.files.set(newName, file); // replaces a file of that name
    };
  }
  return handle;
}

function syncAccessHandle(file) {
  return {
    getSize: () => file.bytes.length,
    truncate(size) {
      file.bytes = file.bytes.slice(0, size);
    },
    read(buffer, { at }) {
      buffer.set(file.bytes.subarray(at, at + buffer.length));
      return Math.min(buffer.length, Math.max(0, file.bytes.length - at));
    },
    write(chunk, { at }) {
      const grown = new Uint8Array(Math.max(file.bytes.length, at + chunk.length));
      grown.set(file.bytes);
      grown.set(chunk, at);
      file.bytes = grown;
      return chunk.length;
    },
    flush() {},
    close() {
      file.locked = false;
    },
  };
}

// The directory's files by name ({bytes, locked, modified?: ms, else now}) are `directory.files`; its
// subdirectories `directory.dirs`. `withMove: false` is a browser whose file handles have no move().
export function fakeDirectory(name = "root", { withMove = true } = {}) {
  const files = new Map();
  const dirs = new Map();
  const entry = (map, key, create, make) => {
    if (!map.has(key)) {
      if (!create) throw notFound(key);
      map.set(key, make());
    }
    return map.get(key);
  };
  const directory = {
    kind: "directory",
    name,
    files,
    dirs,
    getDirectoryHandle: async (key, { create = false } = {}) =>
      entry(dirs, key, create, () => fakeDirectory(key, { withMove })),
    getFileHandle: async (key, { create = false } = {}) =>
      fileHandle(
        entry(files, key, create, () => ({ bytes: new Uint8Array(0), locked: false })),
        {
          parent: directory,
          name: key,
          withMove,
        },
      ),
    removeEntry: async (key) => {
      if (!files.delete(key) && !dirs.delete(key)) throw notFound(key);
    },
    keys: async function* () {
      yield* [...files.keys(), ...dirs.keys()];
    },
    entries: async function* () {
      for (const key of [...files.keys()]) yield [key, await directory.getFileHandle(key)];
      for (const [key, dir] of [...dirs]) yield [key, dir];
    },
  };
  return directory;
}
