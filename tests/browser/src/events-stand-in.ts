// A local stand-in for the hosted usage statistics endpoint (the site Worker's POST /v1/logs;
// a local site is built with --events <data>/events): it takes the OTLP/HTTP JSON logs requests
// pages send (pages/usage/otlp.mjs), checks their outer shape, and appends each as one JSON line
// {session, context, events: [{name, t, ...fields}]} to a file outside the served folder, so that
// a check can read what a page sent. The hosted endpoint validates every field; this one only
// what a check needs to trust the file, and the forms of event names and field keys: the hosted
// endpoint drops a record that breaks them, and here that fails the batch loudly (400).
import { appendFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { BodyTooLarge, readBody } from "./request-body.ts";

export const EVENTS_PATH = "/events";
export const MAX_BODY_BYTES = 64 * 1024; // the hosted endpoint's cap

export interface Batch {
  session: string;
  context: Record<string, unknown>;
  events: ({ name: string; t: number } & Record<string, unknown>)[];
}

type Attribute = { key: string; value: Record<string, unknown> };

const anyValue = (value: Record<string, unknown>): unknown =>
  value.stringValue ?? value.boolValue ?? Number(value.intValue ?? value.doubleValue);

const objectOf = (list: Attribute[]) =>
  Object.fromEntries(list.map(({ key, value }) => [key, anyValue(value)]));

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

// The hosted endpoint's forms (bar-infra workers/site/src/otlp.mjs).
const EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,31}$/;

const hasValidKeys = (record: { attributes?: Attribute[] }) =>
  (record.attributes ?? []).every(({ key }) => FIELD_KEY.test(key) && key !== "t" && key !== "e");

// The batch in an OTLP logs request, or why it is not one.
export function readLogs(body: unknown): Batch | string {
  const resourceLogs = isObject(body) ? body.resourceLogs : null;
  if (!Array.isArray(resourceLogs) || resourceLogs.length !== 1) return "not one resource's logs";
  const { resource, scopeLogs } = resourceLogs[0] ?? {};
  if (!Array.isArray(resource?.attributes) || !Array.isArray(scopeLogs))
    return "no resource or scopes";
  const { "session.id": session, "service.name": _, ...rest } = objectOf(resource.attributes);
  if (typeof session !== "string" || !/^[0-9a-f]{16}$/.test(session)) return "no session";
  const records = scopeLogs.flatMap((scope) => scope?.logRecords ?? []);
  if (records.length === 0) return "no events";
  if (!records.every((r) => typeof r?.eventName === "string")) return "an event without a name";
  if (!records.every((r) => EVENT_NAME.test(r.eventName)))
    return "an event name the endpoint drops";
  if (!records.every(hasValidKeys)) return "a field key the endpoint drops";
  const context = Object.fromEntries(
    Object.entries(rest).map(([k, v]) => [k.replace(/^bar\./, ""), v]),
  );
  const events = records.map((r) => ({
    name: r.eventName as string,
    t: Math.round(Number(r.timeUnixNano ?? 0) / 1e6),
    ...objectOf(r.attributes ?? []),
  }));
  return { session, context, events };
}

function parse(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return null;
  }
}

export class EventsStandIn {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  // Answers POST /events; false for any other request.
  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    headers: Record<string, string>,
  ): Promise<boolean> {
    if (new URL(req.url ?? "/", "http://x").pathname !== EVENTS_PATH) return false;
    if (req.method !== "POST") {
      res.writeHead(405, headers).end();
      return true;
    }
    res.writeHead(await this.take(req), headers).end();
    return true;
  }

  private async take(req: IncomingMessage): Promise<number> {
    let body: Buffer;
    try {
      body = await readBody(req, MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLarge) return 413;
      throw error;
    }
    const batch = readLogs(parse(body));
    if (typeof batch === "string") return 400;
    await appendFile(this.file, `${JSON.stringify(batch)}\n`);
    return 200;
  }
}
