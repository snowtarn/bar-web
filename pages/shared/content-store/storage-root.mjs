// Where the content store lies: the origin private file system, or this context's memory where
// the browser refuses it (a private window of Firefox, blocked site data). What is in memory
// is gone with the page.

import { emptyTree, memoryDirectory } from "./memory-directory.mjs";

let memory = null; // the tree in memory, once the browser has refused

export async function storageRoot(storage = globalThis.navigator?.storage) {
  if (memory) return memoryDirectory(memory);
  try {
    return await storage.getDirectory();
  } catch {
    memory ??= emptyTree();
    return memoryDirectory(memory);
  }
}

// For a worker of this one, which continues with the same files (holdInMemory). Null where the
// browser keeps them.
export const heldInMemory = () => memory;

export function holdInMemory(tree) {
  memory = tree;
}
