// Reading and writing files of an S3-compatible bucket (Cloudflare R2, AWS S3, MinIO) with the AWS
// Signature Version 4, in Node alone. The keys come from the environment (AWS_ACCESS_KEY_ID,
// AWS_SECRET_ACCESS_KEY), as the AWS tools take them, and are never printed.
import { createHash, createHmac } from "node:crypto";

export interface S3Keys {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface S3Bucket {
  endpoint: string; // https://<account>.r2.cloudflarestorage.com, or a region's S3 address
  bucket: string;
  region: string; // "auto" for R2
}

export interface SignedRequest {
  method: string;
  host: string;
  path: string; // already encoded
  headers: Record<string, string>; // lower-case names; signed with host and the x-amz ones
  payloadHash: string;
  amzDate: string; // 20130524T000000Z
  region: string;
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** A path segment encoded as S3 wants it (RFC 3986: only letters, digits and -._~ stay). */
const encodeSegment = (segment: string) =>
  encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export const encodeKey = (key: string) => key.split("/").map(encodeSegment).join("/");

/** The request's Authorization header (AWS Signature Version 4, service s3). */
export function authorization(r: SignedRequest, keys: S3Keys): string {
  const headers: Record<string, string> = {
    ...r.headers,
    host: r.host,
    "x-amz-content-sha256": r.payloadHash,
    "x-amz-date": r.amzDate,
  };
  const names = Object.keys(headers).sort();
  const canonical = [
    r.method,
    r.path,
    "",
    ...names.map((n) => `${n}:${(headers[n] as string).trim()}`),
    "",
    names.join(";"),
    r.payloadHash,
  ].join("\n");
  const day = r.amzDate.slice(0, 8);
  const scope = `${day}/${r.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", r.amzDate, scope, sha256(canonical)].join("\n");
  const signingKey = ["s3", "aws4_request"].reduce(
    (key, part) => hmac(key, part),
    hmac(hmac(`AWS4${keys.secretAccessKey}`, day), r.region),
  );
  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${keys.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

/** The time as the signature takes it: 20130524T000000Z. */
export const amzDateOf = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** The keys from the environment; throws naming the missing one. */
export function keysFromEnv(env = process.env): S3Keys {
  const accessKeyId = env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
  if (!accessKeyId) throw new Error("AWS_ACCESS_KEY_ID is not set (the bucket's access key)");
  if (!secretAccessKey) throw new Error("AWS_SECRET_ACCESS_KEY is not set (the bucket's secret)");
  return { accessKeyId, secretAccessKey };
}

/** How an object is served: its type, and optionally its encoding and cache lifetime. */
export interface ObjectHeaders {
  contentType: string;
  contentEncoding?: string;
  cacheControl?: string;
}

const headersOf = (h: ObjectHeaders): Record<string, string> => ({
  "content-type": h.contentType,
  ...(h.contentEncoding ? { "content-encoding": h.contentEncoding } : {}),
  ...(h.cacheControl ? { "cache-control": h.cacheControl } : {}),
});

/** A signed request for `key` (path-style address: endpoint/bucket/key). */
export function signedRequest(
  b: S3Bucket,
  keys: S3Keys,
  method: string,
  key: string,
  {
    body = new Uint8Array(0) as Uint8Array,
    headers = {} as Record<string, string>,
    now = new Date(),
  } = {},
): { url: URL; init: RequestInit } {
  const url = new URL(b.endpoint);
  const path = `/${encodeSegment(b.bucket)}/${encodeKey(key)}`;
  const payloadHash = sha256(body);
  const amzDate = amzDateOf(now);
  const signed = { method, host: url.host, path, headers, payloadHash, amzDate, region: b.region };
  return {
    url: new URL(path, url),
    init: {
      method,
      ...(method === "PUT" ? { body: new Uint8Array(body) } : {}),
      headers: {
        ...headers,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
        authorization: authorization(signed, keys),
      },
    },
  };
}

/** Writes `body` to `key`; `headers` as a string is the content type alone. */
export async function putObject(
  b: S3Bucket,
  keys: S3Keys,
  key: string,
  body: Uint8Array,
  headers: string | ObjectHeaders,
  now = new Date(),
): Promise<void> {
  const own = headersOf(typeof headers === "string" ? { contentType: headers } : headers);
  const { url, init } = signedRequest(b, keys, "PUT", key, { body, headers: own, now });
  const answer = await fetch(url, init);
  if (!answer.ok)
    throw new Error(`PUT ${b.bucket}/${key}: HTTP ${answer.status} ${await answer.text()}`);
}

/** The object at `key`, as served (its Content-Encoding undone); null if there is none. */
export async function getObject(
  b: S3Bucket,
  keys: S3Keys,
  key: string,
): Promise<{ bytes: Uint8Array; encoded: boolean } | null> {
  const { url, init } = signedRequest(b, keys, "GET", key);
  const answer = await fetch(url, init);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`GET ${b.bucket}/${key}: HTTP ${answer.status}`);
  const encoding = answer.headers.get("content-encoding");
  const encoded = encoding !== null && encoding !== "identity"; // fetch undid it
  return { bytes: new Uint8Array(await answer.arrayBuffer()), encoded };
}

/** Whether the bucket holds `key`. */
export async function hasObject(b: S3Bucket, keys: S3Keys, key: string): Promise<boolean> {
  const { url, init } = signedRequest(b, keys, "HEAD", key);
  const answer = await fetch(url, init);
  if (answer.status === 404) return false;
  if (!answer.ok) throw new Error(`HEAD ${b.bucket}/${key}: HTTP ${answer.status}`);
  return true;
}
