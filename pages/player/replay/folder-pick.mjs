// The player's BAR data folder: chosen with the folder picker, or dropped onto the page.

const WAITING = "waiting for the BAR data folder";
const PICKER_OPTIONS = { id: "bar-data", mode: "read" };

class DropError extends Error {
  name = "DropError";
}

// A user who closes the dialog, and a browser that has no picker, are expected cases.
export function pickerProblem(error) {
  if (error?.name === "DropError") return error.message;
  if (error?.name === "AbortError") return "no folder was chosen";
  if (error?.name === "SecurityError") return "the browser did not allow the folder picker";
  return `the folder picker failed: ${error?.message ?? error}`;
}

// The directory handle of a drop, or an Error naming what was dropped instead.
export async function handleFromDrop(dataTransfer) {
  const item = [...(dataTransfer?.items ?? [])][0];
  const handle = await item?.getAsFileSystemHandle?.();
  if (!handle)
    throw new DropError("drop a folder (this browser gave no folder handle for the drop)");
  if (handle.kind !== "directory") throw new DropError(`${handle.name} is a file; drop the folder`);
  return handle;
}

// Players pick the launcher's "data" folder; the folder around it (data/pool) is accepted too.
export async function dataFolder(handle) {
  if (await hasChild(handle, "pool")) return handle;
  if (await hasChild(handle, "data")) {
    const data = await handle.getDirectoryHandle("data");
    if (await hasChild(data, "pool")) return data;
  }
  return handle;
}

async function hasChild(dir, name) {
  try {
    await dir.getDirectoryHandle(name);
    return true;
  } catch {
    return false;
  }
}

// Shows `button` (picker, where the browser has one) and `input` (webkitdirectory, in every
// browser) and listens for a drop on `target` until a folder arrives. Resolves with
// {kind: "folder", handle} or {kind: "files", files}; a failure is shown in `status`.
export function waitForFolder({
  button,
  input,
  target,
  status,
  picker = globalThis.showDirectoryPicker,
}) {
  button.hidden = !picker;
  input.hidden = false;
  status.textContent = `${WAITING}${picker ? "" : " (choose it with the button, no folder picker in this browser)"}`;
  return new Promise((resolve) => {
    const accept = async (get) => {
      try {
        resolve(await get());
      } catch (error) {
        status.textContent = pickerProblem(error);
      }
    };
    const handleOf = async (get) => ({ kind: "folder", handle: await dataFolder(await get()) });
    button.onclick = () => accept(() => handleOf(() => picker.call(globalThis, PICKER_OPTIONS)));
    input.onchange = () => accept(async () => filesOf(input));
    target.ondragover = (event) => event.preventDefault();
    target.ondrop = (event) => {
      event.preventDefault();
      return accept(() => handleOf(() => handleFromDrop(event.dataTransfer)));
    };
  });
}

function filesOf(input) {
  const files = [...input.files].map((file) => [file.webkitRelativePath, file]);
  if (files.length === 0) throw new DropError("no folder was chosen");
  return { kind: "files", files };
}
