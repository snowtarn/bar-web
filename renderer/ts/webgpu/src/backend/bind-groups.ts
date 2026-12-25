// Bind groups of a pipeline's group 0 or of a layout: the resources in binding
// order (a buffer is bound whole).

export type BindingResource = GPUBuffer | GPUTextureView | GPUSampler;

/**
 * Group 0 of `pipeline` with `resources` at bindings 0, 1, 2, ... (null: no
 * resource at that binding, which the shader does not declare).
 */
export function bindGroup(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  resources: readonly (BindingResource | null)[],
): GPUBindGroup {
  return layoutGroup(device, pipeline.getBindGroupLayout(0), resources);
}

/** The group of `layout` with `resources`, as bindGroup. */
export function layoutGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  resources: readonly (BindingResource | null)[],
): GPUBindGroup {
  return device.createBindGroup({
    layout,
    entries: resources.flatMap((resource, binding) =>
      resource === null
        ? []
        : [{ binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource }],
    ),
  });
}
