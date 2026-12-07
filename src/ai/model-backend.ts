export type WebGpuAvailabilityProbe = { requestAdapter: () => Promise<unknown | null> };

export type LocalChatDevice = 'webgpu' | 'wasm';
export type LocalChatDtype = 'q4' | 'q4f16';

export function localChatDtypeForDevice(device: LocalChatDevice): LocalChatDtype {
  return device === 'webgpu' ? 'q4f16' : 'q4';
}

export async function hasWebGpuAdapter(gpu: WebGpuAvailabilityProbe | undefined): Promise<boolean> {
  if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}
