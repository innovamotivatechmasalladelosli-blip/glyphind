import assert from 'node:assert/strict';
import test from 'node:test';
import { hasWebGpuAdapter, localChatDtypeForDevice } from './model-backend';

test('usa WASM cuando WebGPU está ausente o no consigue un adaptador', async () => {
  assert.equal(await hasWebGpuAdapter(undefined), false);
  assert.equal(await hasWebGpuAdapter({ requestAdapter: async () => null }), false);
  assert.equal(await hasWebGpuAdapter({ requestAdapter: async () => { throw new Error('sin GPU'); } }), false);
});

test('considera WebGPU disponible cuando obtiene un adaptador', async () => {
  assert.equal(await hasWebGpuAdapter({ requestAdapter: async () => ({}) }), true);
});

test('usa q4f16 para WebGPU y q4 para conservar compatibilidad WASM', () => {
  assert.equal(localChatDtypeForDevice('webgpu'), 'q4f16');
  assert.equal(localChatDtypeForDevice('wasm'), 'q4');
});
