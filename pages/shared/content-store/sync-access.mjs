// Opens a stored file for writing. Chromium drops the answer of createSyncAccessHandle() when the
// file's handle is collected as garbage before it comes: the promise then never settles, and the
// download that waits for it stands still for good. So each handle is kept until its call is done.

const opening = new Set();

export async function openSyncAccess(fileHandle) {
  opening.add(fileHandle);
  try {
    return await fileHandle.createSyncAccessHandle();
  } finally {
    opening.delete(fileHandle);
  }
}
