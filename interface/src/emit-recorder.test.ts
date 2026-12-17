import assert from "node:assert/strict";
import { test } from "node:test";
import { emitRecorder } from "./emit-recorder.ts";
import { region } from "./schema.ts";
import { blockSample } from "./tests/definitions.ts";

function recorderHeader(): string {
  const definition = blockSample();
  definition.regions.push(
    region("log", "a log", {
      head: "TableHeader",
      element: "Item",
      count: [4],
      recording: "sequence",
    }),
    region("info", "a record", { head: "Item", recording: "once" }),
  );
  return emitRecorder(definition);
}

const header = recorderHeader();

test("tables are named by their header field", () => {
  assert.match(header, /TABLES\[\] = \{\n\toffsetof\(RenderInterface::Header, tableOffset\),\n\};/);
});

test("regions copied once come first, then those copied by their sequence", () => {
  const once = header.indexOf("infoOffset), Copy::Once, sizeof(RenderInterface::Item), 0, 0, 0}");
  const sequence = header.indexOf(
    "logOffset), Copy::OnSequence, 0, offsetof(RenderInterface::TableHeader, count)",
  );
  assert.ok(once > 0 && sequence > once);
});
