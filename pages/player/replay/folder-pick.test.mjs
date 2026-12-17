import assert from "node:assert/strict";
import { test } from "node:test";
import { directoryHandle } from "../../../tests/fixtures/player/replay-files.mjs";
import { dataFolder, handleFromDrop, pickerProblem, waitForFolder } from "./folder-pick.mjs";

const dropOf = (handle) => ({ items: [{ getAsFileSystemHandle: async () => handle }] });

test("closing the dialog and a refused picker are told apart from a failure", () => {
  assert.match(pickerProblem({ name: "AbortError" }), /no folder was chosen/);
  assert.match(pickerProblem({ name: "SecurityError" }), /did not allow/);
  assert.match(pickerProblem(new Error("boom")), /failed: boom/);
});

test("a dropped folder is its handle; a dropped file is refused by name", async () => {
  const folder = { kind: "directory", name: "data" };
  assert.equal(await handleFromDrop(dropOf(folder)), folder);
  await assert.rejects(handleFromDrop(dropOf({ kind: "file", name: "a.txt" })), /a.txt is a file/);
  await assert.rejects(handleFromDrop({ items: [] }), /drop a folder/);
});

test("the folder around the data folder is understood", async () => {
  const data = directoryHandle({ "pool/ab/cd.gz": "P" });
  const outer = directoryHandle({ "data/pool/ab/cd.gz": "P" });
  assert.equal(await dataFolder(data), data);
  const found = await dataFolder(outer);
  assert.notEqual(found, outer);
  await found.getDirectoryHandle("pool");
});

test("a failed pick is shown and the page keeps waiting for a folder", async () => {
  const status = { textContent: "" };
  const button = {};
  const target = {};
  const picker = async () => {
    throw { name: "AbortError" };
  };
  const waiting = waitForFolder({ button, input: {}, target, status, picker });
  await button.onclick();
  assert.match(status.textContent, /no folder was chosen/);
  const handle = { kind: "directory", ...directoryHandle({ "pool/ab/cd.gz": "P" }) };
  await target.ondrop({ preventDefault() {}, dataTransfer: dropOf(handle) });
  assert.deepEqual(await waiting, { kind: "folder", handle });
});

test("without a folder picker the file input is the way in", async () => {
  const input = { files: [] };
  const button = { hidden: false };
  const status = { textContent: "" };
  const waiting = waitForFolder({ button, input, target: {}, status, picker: undefined });
  assert.equal(button.hidden, true);
  assert.equal(input.hidden, false);
  await input.onchange();
  assert.match(status.textContent, /no folder was chosen/);
  input.files = [{ webkitRelativePath: "data/a" }, { webkitRelativePath: "data/b" }];
  await input.onchange();
  const { kind, files } = await waiting;
  assert.equal(kind, "files");
  assert.deepEqual(
    files.map(([path]) => path),
    ["data/a", "data/b"],
  );
});
