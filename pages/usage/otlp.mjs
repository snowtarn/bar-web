// A batch of events as an OTLP/HTTP JSON logs request: one resource for this page load, one
// scope, and a log record per event with its name as `eventName` and its fields as attributes.

const SERVICE = "bar-web";
const SCOPE = { name: "bar-web.usage", version: "1" };

const INFO = 9; // OpenTelemetry's severity numbers
const ERROR = 17;

// Integers as decimal text: the JSON mapping's rule for 64-bit numbers.
export function anyValue(value) {
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (Number.isInteger(value)) return { intValue: String(value) };
  return { doubleValue: value };
}

export function attributes(object) {
  return Object.entries(object)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => ({ key, value: anyValue(value) }));
}

function resourceAttributes(session, context, { dropped = 0, seq } = {}) {
  return attributes({
    "service.name": SERVICE,
    "session.id": session,
    "bar.page": context.page,
    "bar.replay": context.replay,
    "bar.renderer": context.renderer,
    "bar.profile": context.profile,
    "bar.input": context.input,
    "bar.connection": context.connection,
    "bar.cores": context.cores,
    "bar.memory_gb": context.memoryGb,
    "bar.pixel_ratio": context.pixelRatio,
    "bar.release": context.release,
    "bar.automated": context.automated,
    "bar.dropped": dropped > 0 ? dropped : undefined,
    "bar.seq": seq,
    "bar.visitor": context.visitor,
  });
}

// `ms`: milliseconds since 1970.
export function logRecord({ name, ...fields }, ms) {
  return {
    timeUnixNano: `${ms}000000`,
    severityNumber: name === "error" ? ERROR : INFO,
    eventName: name,
    attributes: attributes(fields),
  };
}

export function logsRequest(session, context, records, batch = {}) {
  return {
    resourceLogs: [
      {
        resource: { attributes: resourceAttributes(session, context, batch) },
        scopeLogs: [{ scope: SCOPE, logRecords: records }],
      },
    ],
  };
}
