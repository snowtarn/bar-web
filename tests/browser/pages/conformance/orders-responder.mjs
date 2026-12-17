// The engine side's orders answers for a dump: a dump is one frame with
// no engine behind it, so nothing answers the renderer's orders requests.
// This answers them from a fixture of command queues
// (tests/fixtures/conformance/NAME-orders.json, the recording's queues at the
// dump's frame), writing the orders answer as the exporter does (under its
// sequence, for the request it answers, each unit's share of the pool).
// Called once per animation frame.
import { RenderInterface as RI, writeRecord } from "../../../../renderer/ts/scene/dist/index.js";

const header = (view, field) => view.getUint32(RI.Header[field], true);

// A command as the pool holds it.
function record(c) {
  return {
    id: c.id,
    options: c.options,
    paramCount: c.paramCount,
    params: Array.from({ length: RI.COMMAND_PARAMS }, (_, k) => c.params[k] ?? 0),
  };
}

// The records each of `count` units may take (the exporter's rule).
const share = (count) =>
  Math.min(RI.MAX_DETAIL_COMMANDS, Math.floor(RI.ORDER_POOL_RECORDS / Math.max(count, 1)));

// The answer's entries and pool for the units `ids` from `units` ({id: {commandCount, commands}}).
function ordersAnswer(ids, units) {
  const pool = [];
  const each = share(ids.length);
  const entries = ids.map((unitId) => {
    const queue = units[unitId];
    if (!queue) return { unitId, first: pool.length, status: RI.OrdersStatus.NoUnit };
    const commands = queue.commands.slice(0, each);
    const entry = {
      unitId,
      first: pool.length,
      commandsWritten: commands.length,
      commandCount: queue.commandCount,
      status: RI.OrdersStatus.Ok,
    };
    pool.push(...commands.map(record));
    return entry;
  });
  return { entries, pool };
}

/** Answers each new orders request in `buffer`'s block from `units` ({id: {commandCount, commands}}). */
export function ordersResponder(buffer, { frame, units }) {
  const view = new DataView(buffer);
  const request = header(view, "ordersRequestOffset");
  const answer = header(view, "ordersOffset");
  let answered = 0;
  return () => {
    const sequence = view.getUint32(request + RI.OrdersRequest.sequence, true);
    if (sequence === answered || (sequence & 1) !== 0) return;
    answered = sequence;
    const count = view.getUint32(request + RI.OrdersRequest.count, true);
    const ids = Array.from({ length: count }, (_, i) =>
      view.getUint32(request + RI.OrdersRequest.unitIds + 4 * i, true),
    );
    const { entries, pool } = ordersAnswer(ids, units);
    const lock = view.getUint32(answer + RI.OrdersAnswer.sequence, true);
    view.setUint32(answer + RI.OrdersAnswer.sequence, lock + 1, true);
    writeRecord(view, answer, "OrdersAnswer", {
      requestSequence: sequence,
      frame,
      count,
      recordsWritten: pool.length,
      poolOffset: RI.OrdersAnswer.pool,
      poolCapacity: RI.ORDER_POOL_RECORDS,
      commandBytes: RI.CommandRecord.bytes,
      entries,
      pool,
    });
    view.setUint32(answer + RI.OrdersAnswer.sequence, lock + 2, true);
  };
}
