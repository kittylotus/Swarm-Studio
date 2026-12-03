import { expressionPrompt, type SheetProject, type ExpressionTile, type NodeSchema } from './pipeline.ts';
import { isAnimaModel, nodeChoices } from './anima.ts';
import type { SwarmModel } from '../swarm/types';
import type { ExpressionLora } from './loras';

// Ported from LumiSwarm src/workflows/reference-adapters.ts. Keep the adapter
// wiring and installed-node contracts aligned; only transport is app-specific.
import { isReferenceMethod } from './reference-settings.ts';
export { referenceAdapters, isReferenceMethod } from './reference-settings.ts';
export const isKreaModel = (model: SwarmModel) => /krea[-_. ]?2/i.test([model.architecture, model.compat_class, model.name, model.title].join(' '));
export const referenceWeightPattern = (method: string): RegExp => method === 'krea-identity'
    ? /krea2_identity_edit_v2(?:_r(?:64|128))?\.safetensors$/i
    : method === 'krea-reid' ? /krea2_reid_rank32\.safetensors$/i : /\.safetensors$/i;
export function referenceWeightChoices(schema: Record<string, NodeSchema>, method: string): string[] {
    return nodeChoices(schema, method === 'anima-ipadapter' ? 'AnimaIPAdapterLoader' : 'LoraLoaderModelOnly', method === 'anima-ipadapter' ? 'ip_adapter_name' : 'lora_name').filter(name => referenceWeightPattern(method).test(name));
}
const leaf = (name: string) => name.replaceAll('\\', '/').split('/').pop()!;
const key = (name: string) => name.trim().replaceAll('\\', '/').replace(/\.(safetensors|ckpt|pt|pth|gguf)$/i, '').toLowerCase();
function installedFile(selected: string, choices: string[], label: string, match: RegExp, strict = false): string {
    if (selected.trim() && selected !== 'Automatic') {
        if (!choices.includes(selected)) throw new Error(`The selected ${label} is not installed: ${selected}.`);
        if (strict && !match.test(selected)) throw new Error('The selected adapter weights do not match this reference method.');
        return selected;
    }
    const matches = choices.filter(name => match.test(name));
    if (matches.length === 1) return matches[0]!;
    throw new Error(matches.length ? `Multiple ${label} files match. Select the exact installed filename.` : `Install matching ${label} weights and check loaded nodes.`);
}

export function referenceWorkflow(project: SheetProject, tile: ExpressionTile, schema: Record<string, NodeSchema>, loras?: ExpressionLora[], selectedModel?: SwarmModel) {
    if (!isReferenceMethod(project.engine)) throw new Error('Choose a supported reference method.');
    const method = project.engine;
    const krea = method !== 'anima-ipadapter';
    if (!(krea ? isKreaModel : isAnimaModel)(selectedModel ?? { name: project.model })) throw new Error(`Choose a recognized ${krea ? 'Krea 2' : 'Anima'} model for this reference method.`);
    if (!/^data:image\/[\w.+-]+;base64,.+/.test(project.reference)) throw new Error('Add a reference portrait before rendering.');
    if (project.useLoras && !loras) throw new Error('Disable composer LoRAs before standalone workflow export. The live pipeline can apply them.');
    type Link = [string, number];
    const graph: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {};
    const installed = (type: string, inputs: Record<string, unknown>): Link => {
        const info = schema[type];
        if (!info) throw new Error(`Install the required reference node: ${type}.`);
        const fields = { ...info.input?.required, ...info.input?.optional };
        const values: Record<string, unknown> = {};
        for (const [name, [, config]] of Object.entries(info.input?.required ?? {})) {
            if (config?.default !== undefined) values[name] = config.default;
            else {
                const first = nodeChoices(schema, type, name)[0];
                if (first !== undefined) values[name] = first;
            }
        }
        for (const [name, value] of Object.entries(inputs)) {
            if (!Object.hasOwn(fields, name)) throw new Error(`Update ${type}: input ${name} is unavailable.`);
            const choices = nodeChoices(schema, type, name);
            if (choices.length && !choices.includes(String(value))) throw new Error(`Choose an installed ${name} for ${type}.`);
            values[name] = value;
        }
        for (const name of Object.keys(info.input?.required ?? {})) if (!Object.hasOwn(values, name)) throw new Error(`Unsupported required ${type} input: ${name}.`);
        const id = String(Object.keys(graph).length + 1);
        graph[id] = { class_type: type, inputs: values };
        return [id, 0];
    };
    const file = (type: string, input: string, requested: string, match: RegExp, strict = false) => {
        if (!schema[type]) throw new Error(`Install the required reference node: ${type}.`);
        return installedFile(requested, nodeChoices(schema, type, input), input, match, strict);
    };
    // Swarm may advertise an extensionless or folder-prefixed name. Resolve to
    // the installed loader entry without silently choosing between duplicates.
    const loader = /\.gguf$/i.test(project.model) ? 'UnetLoaderGGUF' : 'UNETLoader';
    const inventory = nodeChoices(schema, loader, 'unet_name');
    const selected = key(project.model).replace(/^diffusion_models\//, '');
    const exact = inventory.filter(name => key(name) === selected);
    const matches = exact.length ? exact : inventory.filter(name => leaf(key(name)) === leaf(selected));
    if (matches.length !== 1) throw new Error(`Model “${project.model}” is ${matches.length ? 'ambiguous' : 'missing'} in ${loader}. Choose a folder-qualified installed diffusion model.`);
    let model = installed(loader, { unet_name: matches[0], ...(loader === 'UNETLoader' ? { weight_dtype: 'default' } : {}) });
    const image = installed('SwarmLoadImageB64', { image_base64: project.reference.split(',')[1] });
    const vae = installed('VAELoader', { vae_name: file('VAELoader', 'vae_name', project.referenceVae, /qwen.*vae/i) });
    let clip = installed('CLIPLoader', { clip_name: file('CLIPLoader', 'clip_name', project.referenceTextEncoder, krea ? /qwen3[-_]?vl/i : /qwen[_-]?3[_-]?0?6b/i), type: krea ? 'krea2' : 'stable_diffusion', device: 'default' });
    const pattern = referenceWeightPattern(method);
    const enabled = (loras ?? []).filter(lora => lora.enabled);
    const styles: ExpressionLora[] = [];
    for (const lora of enabled) {
        if ((method === 'krea-identity' || method === 'krea-reid') && pattern.test(leaf(lora.name))) continue;
        if (/^(?:krea2_(?:identity_edit|general_edit|reid)|anima_ref_adapter)/i.test(leaf(lora.name))) throw new Error('Remove other functional reference-adapter weights from the LoRA stack. Choose one reference method.');
        const choices = nodeChoices(schema, 'LoraLoader', 'lora_name');
        const exact = choices.filter(name => key(name) === key(lora.name));
        const matches = exact.length ? exact : choices.filter(name => leaf(key(name)) === leaf(key(lora.name)));
        if (matches.length !== 1) throw new Error(`Composer LoRA “${lora.name}” is ${matches.length ? 'ambiguous' : 'missing'} in ComfyUI.`);
        model = installed('LoraLoader', { model, clip, lora_name: matches[0], strength_model: lora.weight, strength_clip: lora.weight });
        clip = [model[0], 1];
        styles.push(lora);
    }
    const prompt = [...styles.filter(lora => lora.useTrigger).map(lora => lora.triggerPhrase.replaceAll(';', ',').trim()), expressionPrompt(project, tile, selectedModel)].filter(Boolean).join(', ');
    const latent = installed(method === 'krea-identity' ? 'EmptySD3LatentImage' : 'EmptyLatentImage', { width: project.width, height: project.height, batch_size: 1 });
    let positive: Link, negative: Link;
    if (method === 'anima-ipadapter') {
        const adapter = installed('AnimaIPAdapterLoader', { ip_adapter_name: file('AnimaIPAdapterLoader', 'ip_adapter_name', project.referenceAdapterModel, pattern), auto_download: false });
        model = installed('AnimaIPAdapterApply', { model, ip_adapter: adapter, ref_image: image, strength: Math.min(2, project.referenceStrength) });
        positive = installed('CLIPTextEncode', { clip, text: prompt });
        negative = installed('CLIPTextEncode', { clip, text: project.negative });
    } else if (method === 'krea-identity') {
        model = installed('LoraLoaderModelOnly', { model, lora_name: file('LoraLoaderModelOnly', 'lora_name', project.referenceAdapterModel, pattern, true), strength_model: 1 });
        model = installed('Krea2EditModelPatch', { model, source_latent: installed('VAEEncode', { pixels: image, vae }), vae, source_image: image, target_latent: latent, ref_boost: project.referenceStrength, fit_mode: 'fit', ref_position: 'beside (right of target)' });
        positive = installed('Krea2EditGroundedEncode', { clip, prompt, image, grounding_px: 768 });
        negative = installed('Krea2EditGroundedEncode', { clip, prompt: project.negative, image, grounding_px: 768 });
    } else if (method === 'krea-reid') {
        model = installed('LoraLoaderModelOnly', { model, lora_name: file('LoraLoaderModelOnly', 'lora_name', project.referenceAdapterModel, pattern, true), strength_model: 1 });
        model = installed('Krea2OstrisEditModelPatch', { model, kv_cache: true });
        const scaled = installed('ImageScaleToTotalPixels', { image, upscale_method: 'area', megapixels: .140625, resolution_steps: 16 });
        const encode = (prompt: string) => installed('FluxKontextMultiReferenceLatentMethod', { conditioning: installed('TextEncodeKrea2OstrisEdit', { clip, vae, prompt, image1: scaled }), reference_latents_method: 'index_timestep_zero' });
        positive = encode(prompt); negative = encode(project.negative);
    } else {
        const card = installed('KGKrea2ImageGuideCardV11', { 'Reference image': image, 'How strongly this image guides': Math.min(3, project.referenceStrength), 'Use image for': project.referencePurpose });
        positive = installed('KGTextEncodeKreaImageReferencesV11', { 'Krea CLIP': clip, 'Final image prompt': prompt, 'Reference 1 guide card': card });
        negative = installed('KGTextEncodeKreaImageReferencesV11', { 'Krea CLIP': clip, 'Final image prompt': project.negative });
        model = installed('ModelSamplingAuraFlow', { model, shift: 3.14 });
    }
    const samples = installed('KSampler', { model, positive, negative, latent_image: latent, denoise: 1, seed: (project.seed + tile.seedOffset) % 2147483647, steps: method === 'krea-reid' ? 8 : project.steps, cfg: method === 'krea-reid' ? 1 : project.cfg, sampler_name: method === 'krea-reid' ? 'euler' : project.sampler, scheduler: method === 'krea-reid' ? 'simple' : project.scheduler });
    installed('SwarmSaveImageWS', { images: installed('VAEDecode', { samples, vae }) });
    return graph;
}
