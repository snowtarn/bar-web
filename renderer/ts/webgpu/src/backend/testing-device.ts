// A stand-in device for the tests of making pipelines: it keeps what it was asked for.

Object.assign(globalThis, { GPUShaderStage: { VERTEX: 1, FRAGMENT: 2 } });

type Descriptor = GPURenderPipelineDescriptor;

/** Render pipelines whose shader (its code) is `broken` fail when made ahead. */
export function fakeDevice(broken?: string) {
  const ahead: Descriptor[] = [];
  const atOnce: Descriptor[] = [];
  const device = {
    queue: { onSubmittedWorkDone: async () => {} },
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createShaderModule: ({ code }: { code: string }) => ({ code }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: async () => ({ made: "ahead" }),
    createRenderPipelineAsync: async (descriptor: Descriptor) => {
      ahead.push(descriptor);
      if (codeOf(descriptor) === broken) throw new Error("GPUPipelineError");
      return { made: "ahead" };
    },
    createRenderPipeline: (descriptor: Descriptor) => {
      atOnce.push(descriptor);
      return { made: "at once" };
    },
  } as unknown as GPUDevice;
  return { device, ahead, atOnce };
}

export const codeOf = ({ vertex }: Descriptor): string =>
  (vertex.module as unknown as { code: string }).code;
