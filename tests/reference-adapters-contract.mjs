import assert from 'node:assert/strict';
import { defaultSheet, normalizeSheet, expressionTiles } from '../src/expressions/pipeline.ts';
import { referenceWorkflow, referenceAdapters } from '../src/expressions/reference-adapters.ts';
import { schema } from './fixtures/reference-schema.mjs';
const tile = expressionTiles(1)[0];
const base = { ...defaultSheet(), reference: 'data:image/png;base64,QUJD', useStylePreset: false };
const named = (graph, type) => Object.entries(graph).filter(([, node]) => node.class_type === type);
const style = { id: 'style', name: 'style.safetensors', enabled: true, weight: .8, useTrigger: true, triggerPhrase: 'soft light' };
for (const method of referenceAdapters) {
  const project = normalizeSheet({ ...base, engine: method.id, model: method.family === 'anima' ? 'anima.safetensors' : 'krea2_turbo.safetensors', referenceStrength: method.strength });
  const graph = referenceWorkflow(project, tile, schema);
  const sampler = named(graph, 'KSampler')[0][1];
  assert.equal(sampler.inputs.denoise, 1);
  assert.equal(named(graph, 'SwarmLoadImageB64')[0][1].inputs.image_base64, 'QUJD');
  assert.equal(named(graph, 'SwarmSaveImageWS').length, 1);
  for (const node of Object.values(graph)) for (const value of Object.values(node.inputs)) if (Array.isArray(value)) assert.ok(graph[value[0]], `Dangling link ${value}`);
  if (method.id === 'anima-ipadapter') {
    assert.equal(named(graph, 'AnimaIPAdapterApply')[0][1].inputs.strength, .65);
    assert.equal(named(graph, 'AnimaIPAdapterApply')[0][1].inputs.use_lora, true);
    assert.equal(named(graph, 'AnimaIPAdapterLoader')[0][1].inputs.auto_download, false);
  } else if (method.id === 'krea-identity') {
    const patch = named(graph, 'Krea2EditModelPatch')[0][1];
    assert.deepEqual(patch.inputs.target_latent, sampler.inputs.latent_image);
    assert.equal(patch.inputs.ref_position, 'beside (right of target)');
    assert.equal(patch.inputs.ref_boost, 2);
    assert.equal(named(graph, 'Krea2EditGroundedEncode').length, 2);
    assert.equal(named(graph, 'EmptySD3LatentImage').length, 1);
  } else if (method.id === 'krea-reid') {
    assert.equal(named(graph, 'Krea2OstrisEditModelPatch')[0][1].inputs.kv_cache, true);
    assert.equal(named(graph, 'FluxKontextMultiReferenceLatentMethod').length, 2);
    assert.equal(named(graph, 'ImageScaleToTotalPixels')[0][1].inputs.megapixels, .140625);
    assert.equal(sampler.inputs.steps, 8); assert.equal(sampler.inputs.cfg, 1);
    assert.equal(sampler.inputs.sampler_name, 'euler'); assert.equal(sampler.inputs.scheduler, 'simple');
  } else {
    const card = named(graph, 'KGKrea2ImageGuideCardV11')[0];
    assert.deepEqual(graph[sampler.inputs.positive[0]].inputs['Reference 1 guide card'], [card[0], 0]);
    assert.equal(card[1].inputs['Use image for'], 'keep the same subject');
    assert.equal(named(graph, 'LoraLoaderModelOnly').length, 0);
    assert.equal(named(graph, 'ModelSamplingAuraFlow')[0][1].inputs.shift, 3.14);
  }
  const styled = referenceWorkflow({ ...project, useLoras: true }, tile, schema, [style]);
  assert.equal(named(styled, 'LoraLoader').length, 1);
  assert.match(JSON.stringify(styled), /soft light/);
  assert.throws(() => referenceWorkflow({ ...project, useLoras: true }, tile, schema), /standalone workflow export/);
  assert.throws(() => referenceWorkflow({ ...project, reference: '' }, tile, schema), /reference portrait/);
  assert.throws(() => referenceWorkflow({ ...project, model: 'sdxl.safetensors' }, tile, schema), /recognized/);
  assert.throws(() => referenceWorkflow(project, tile, { ...schema, SwarmSaveImageWS: undefined }), /SwarmSaveImageWS/);
  const roundtrip = normalizeSheet(JSON.parse(JSON.stringify({ ...project, referenceTextEncoder: 'explicit.safetensors', referencePurpose: 'balanced' })));
  assert.equal(roundtrip.engine, method.id); assert.equal(roundtrip.referenceTextEncoder, 'explicit.safetensors');
  assert.equal(roundtrip.referencePurpose, 'balanced'); assert.equal(roundtrip.referenceStrength, method.strength);
}
const project = { ...base, engine: 'krea-identity', model: 'krea2_turbo.safetensors', referenceStrength: 2 };
let broken = structuredClone(schema); delete broken.Krea2EditModelPatch.input.optional.target_latent;
assert.throws(() => referenceWorkflow(project, tile, broken), /Update Krea2EditModelPatch.*target_latent/);
broken = structuredClone(schema); broken.Krea2EditGroundedEncode.input.required.surprise = ['MODEL'];
assert.throws(() => referenceWorkflow(project, tile, broken), /Unsupported required.*surprise/);
broken = structuredClone(schema); broken.LoraLoaderModelOnly.input.required.lora_name[0].push('krea2_identity_edit_v2_r64.safetensors');
assert.throws(() => referenceWorkflow(project, tile, broken), /Multiple.*lora_name/);
assert.doesNotThrow(() => referenceWorkflow({ ...project, referenceAdapterModel: 'krea2_identity_edit_v2_r64.safetensors' }, tile, broken));
assert.throws(() => referenceWorkflow({ ...project, referenceAdapterModel: 'krea2_reid_rank32.safetensors' }, tile, schema), /do not match/);
assert.throws(() => referenceWorkflow(project, tile, schema, [{ ...style, name: 'krea2_general_edit_v2.safetensors' }]), /one reference method/);
const dedup = referenceWorkflow(project, tile, schema, [style, { ...style, name: 'krea2_identity_edit_v2.safetensors' }]);
assert.equal(named(dedup, 'LoraLoader').length, 1); assert.equal(named(dedup, 'LoraLoaderModelOnly').length, 1);
broken = structuredClone(schema); broken.UNETLoader.input.required.unet_name[0] = ['a/krea2_turbo.safetensors', 'b/krea2_turbo.safetensors'];
assert.throws(() => referenceWorkflow(project, tile, broken), /ambiguous/);
assert.doesNotThrow(() => referenceWorkflow({ ...project, model: 'a/krea2_turbo.safetensors' }, tile, broken));
assert.doesNotThrow(() => referenceWorkflow({ ...project, model: 'diffusion_models/krea2_turbo' }, tile, schema));
assert.doesNotThrow(() => referenceWorkflow({ ...base, engine: 'anima-ipadapter', model: 'anima.gguf' }, tile, schema));
const legacy = normalizeSheet({ version: 2, engine: 'anima' });
assert.equal(legacy.engine, 'anima'); assert.equal(legacy.animaAdapter, 'anima_ref_adapter_v2_r64.safetensors');
console.log('PASS reference adapter graphs, installed schema validation, LoRA order/conflicts, model inventories and persistence');
