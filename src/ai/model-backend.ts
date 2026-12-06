export type WebGpuAvailabilityProbe = { requestAdapter: () => Promise<unknown | null> };

export async function hasWebGpuAdapter(gpu: WebGpuAvailabilityProbe | undefined): Promise<boolean> {
  if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}
