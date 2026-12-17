import assert from "node:assert/strict";
import { test } from "node:test";
import { missingSceneBuild } from "./scene-build.ts";

const notFound = (message: string) =>
  Object.assign(new Error(message), { code: "ERR_MODULE_NOT_FOUND" });

test("a missing module of the scene's build is told apart from any other failure", () => {
  assert.equal(
    missingSceneBuild(notFound("Cannot find module '/r/renderer/ts/scene/dist/interface.js'")),
    true,
  );
  assert.equal(missingSceneBuild(notFound("Cannot find package 'jpeg-js'")), false);
  assert.equal(missingSceneBuild(new Error("/scene/dist/")), false);
});
