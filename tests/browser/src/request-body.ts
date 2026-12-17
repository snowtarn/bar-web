import type { IncomingMessage } from "node:http";

export class BodyTooLarge extends Error {}

// The request's body, which must not be longer than `limit` bytes: reading stops at the
// first chunk that goes over (the rest is never held), whatever the headers said.
export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += (chunk as Buffer).length;
    if (bytes > limit) throw new BodyTooLarge();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
