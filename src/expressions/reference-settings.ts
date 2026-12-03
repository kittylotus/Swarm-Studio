export const referenceAdapters = [
    { id: 'anima-ipadapter', label: 'Anima IP-Adapter · SigLIP2', family: 'anima', strength: .65, max: 2, guide: 'https://github.com/i5031337/comfyui-anima-ipadapter' },
    { id: 'krea-identity', label: 'Krea 2 · Identity Edit V2', family: 'krea', strength: 2, max: 10, guide: 'https://github.com/lbouaraba/comfyui-krea2edit' },
    { id: 'krea-reid', label: 'Krea 2 · ReID', family: 'krea', strength: 1, max: 1, guide: 'https://huggingface.co/yijunwang2/krea2-reid' },
    { id: 'krea-reference', label: 'Krea 2 · Reference V11', family: 'krea', strength: .2, max: 3, guide: 'https://github.com/kgilper/krea-reference' },
] as const;
export type ReferenceMethod = typeof referenceAdapters[number]['id'];
export const isReferenceMethod = (engine: string): engine is ReferenceMethod => referenceAdapters.some(item => item.id === engine);
