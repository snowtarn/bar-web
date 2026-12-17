// Counts the ArrayBuffers and typed arrays a thread makes, by call site, which
// the sampling heap profiler cannot see (their backing stores are outside the
// JavaScript heap). It is evaluated in a target (the page or a worker) by
// alloc-recorder.ts, which wraps the constructors in proxies and tallies each
// construction that makes memory (a length, a list, an ArrayBuffer; not a view
// of a buffer that exists) with its top stack frames, and the copies made by
// `slice`. Measurement only: the stacks cost time.

export interface TallyRow {
  site: string; // the innermost frames, outermost last
  kind: string;
  objects: number;
  bytes: number;
}

interface TallyApi {
  begin(): void;
  end(): TallyRow[];
}

export function installTally(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  if (g.__tally) return;
  const rows = new Map<string, TallyRow>();
  let active = false;
  const SKIP = 4; // the Error line, site, record and the wrapper
  const FRAMES = 4;
  const site = (skip = SKIP): string =>
    (new Error().stack ?? "")
      .split("\n")
      .slice(skip, skip + FRAMES)
      .map((s) =>
        s
          .trim()
          .replace(/^at /, "")
          .replace(/https?:\/\/[^/]+\//, ""),
      )
      .join(" < ");
  const record = (kind: string, bytes: number, where = site()): void => {
    const key = `${kind} ${where}`;
    const row = rows.get(key) ?? { site: where, kind, objects: 0, bytes: 0 };
    row.objects++;
    row.bytes += bytes;
    rows.set(key, row);
  };
  const isView = (args: unknown[]): boolean => args[0] instanceof ArrayBuffer;
  const bytesOf = (name: string, arg: unknown, per: number): number => {
    if (name === "ArrayBuffer") return typeof arg === "number" ? arg : 0;
    if (typeof arg === "number") return arg * per;
    if (arg && typeof (arg as ArrayLike<number>).length === "number")
      return (arg as ArrayLike<number>).length * per;
    return 0;
  };
  const names = [
    "ArrayBuffer",
    "Int8Array",
    "Uint8Array",
    "Uint8ClampedArray",
    "Int16Array",
    "Uint16Array",
    "Int32Array",
    "Uint32Array",
    "Float32Array",
    "Float64Array",
    "BigInt64Array",
    "BigUint64Array",
  ];
  for (const name of names) {
    const Native = g[name] as { new (...a: unknown[]): unknown; BYTES_PER_ELEMENT?: number };
    g[name] = new Proxy(Native, {
      construct(target, args, newTarget) {
        const made = Reflect.construct(target, args, newTarget);
        if (active && (name === "ArrayBuffer" || !isView(args)))
          record(name, bytesOf(name, args[0], Native.BYTES_PER_ELEMENT ?? 1));
        return made;
      },
    });
  }
  const ImageDataNative = g.ImageData as (new (...a: unknown[]) => unknown) | undefined;
  if (ImageDataNative)
    g.ImageData = new Proxy(ImageDataNative, {
      construct(target, args, newTarget) {
        const made = Reflect.construct(target, args, newTarget);
        if (active && typeof args[0] === "number")
          record("ImageData", args[0] * (args[1] as number) * 4);
        return made;
      },
    });
  const sliced = (proto: { slice: (...a: unknown[]) => { byteLength: number } }, kind: string) => {
    const slice = proto.slice;
    proto.slice = function (this: unknown, ...a: unknown[]) {
      const out = slice.apply(this, a);
      if (active) record(kind, out.byteLength);
      return out;
    };
  };
  sliced(ArrayBuffer.prototype as never, "ArrayBuffer.slice");
  sliced(Object.getPrototypeOf(Uint8Array.prototype), "TypedArray.slice");
  // What the browser makes for a caller: a promise's bytes when it resolves, or a result's.
  const browserMade = (
    owner: string,
    method: string,
    bytes: (r: never) => number,
    wait: boolean,
  ) => {
    const proto = (
      g[owner] as { prototype?: Record<string, (...a: unknown[]) => unknown> } | undefined
    )?.prototype;
    const original = proto?.[method];
    if (!proto || !original) return;
    proto[method] = function (this: unknown, ...a: unknown[]) {
      const where = active ? site(3) : "";
      const out = original.apply(this, a);
      if (!active) return out;
      if (!wait) {
        record(`${owner}.${method}`, bytes(out as never), where);
        return out;
      }
      return (out as Promise<unknown>).then((r) => {
        record(`${owner}.${method}`, bytes(r as never), where);
        return r;
      });
    };
  };
  const size = (r: { byteLength?: number; size?: number; data?: { length: number } }) =>
    r?.byteLength ?? r?.size ?? r?.data?.length ?? 0;
  browserMade("Response", "arrayBuffer", size, true);
  browserMade("Blob", "arrayBuffer", size, true);
  browserMade("CanvasRenderingContext2D", "getImageData", size, false);
  browserMade("OffscreenCanvasRenderingContext2D", "getImageData", size, false);
  browserMade("GPUBuffer", "getMappedRange", size, false);
  g.__tally = {
    begin: () => {
      rows.clear();
      active = true;
    },
    end: () => {
      active = false;
      return [...rows.values()];
    },
  } satisfies TallyApi;
}
