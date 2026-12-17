// Remembers the buffers and textures made through a device, so that a backend
// can free them all when it is disposed: a disposed viewer must not leave its
// GPU memory to the garbage collector. The device it hands out is the real
// one behind a proxy that makes no other difference. A resource that nothing
// else refers to any more is not kept alive by the tracker.

type Destroyable = { destroy(): void };

export interface ResourceTracker {
  /** The device to make the backend's resources with. */
  readonly device: GPUDevice;
  /** Resources made, that nothing has let go of yet (they may have been destroyed). */
  readonly alive: number;
  /** Destroys everything made so far (what was destroyed already is left alone). */
  destroyAll(): void;
}

const TRACKED = new Set<string | symbol>(["createBuffer", "createTexture"]);

export function trackResources(device: GPUDevice): ResourceTracker {
  const resources = new Set<WeakRef<Destroyable>>();
  const methods = new Map<string | symbol, unknown>();
  const method = (key: string | symbol, fn: (...args: unknown[]) => unknown) => {
    const made = (...args: unknown[]) => {
      const result = fn.apply(device, args);
      if (TRACKED.has(key)) resources.add(new WeakRef(result as Destroyable));
      return result;
    };
    methods.set(key, made);
    return made;
  };
  const proxy = new Proxy(device, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return methods.get(key) ?? method(key, value);
    },
  });
  return {
    device: proxy,
    get alive() {
      return [...resources].filter((resource) => resource.deref() !== undefined).length;
    },
    destroyAll() {
      for (const resource of resources) resource.deref()?.destroy();
      resources.clear();
    },
  };
}
