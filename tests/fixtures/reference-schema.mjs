import definitions from './reference-node-schemas.json' with { type: 'json' };
import { schema as common, node } from './anima-schema.mjs';
// Adapter definitions are copied verbatim from LumiSwarm's validated fixture.
// Standard/image bridge nodes are standalone's existing transport contract.
export const schema = {
  ...common, ...definitions,
  KSampler: node({ model: 'MODEL', positive: 'CONDITIONING', negative: 'CONDITIONING', latent_image: 'LATENT', seed: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: ['euler', 'er_sde'], scheduler: ['normal', 'simple'], denoise: 'FLOAT' }),
  EmptySD3LatentImage: node({ width: 'INT', height: 'INT', batch_size: 'INT' }),
  VAEEncode: node({ pixels: 'IMAGE', vae: 'VAE' }),
};
