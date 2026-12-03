# Expression Studio reference adapters

In **Expression Studio → Rendering → Reference → Render method**, select:

| Method | Required custom nodes | Reference weights |
| --- | --- | --- |
| Anima IP-Adapter · SigLIP2 | `AnimaIPAdapterLoader`, `AnimaIPAdapterApply` | Anima IP weights plus SigLIP2, installed separately |
| Krea 2 · Identity Edit V2 | `Krea2EditModelPatch`, `Krea2EditGroundedEncode` | One `krea2_identity_edit_v2` full/r128/r64 LoRA |
| Krea 2 · ReID | `Krea2OstrisEditModelPatch`, `TextEncodeKrea2OstrisEdit` | `krea2_reid_rank32.safetensors` |
| Krea 2 · Reference V11 | `KGKrea2ImageGuideCardV11`, `KGTextEncodeKreaImageReferencesV11` | No extra trained adapter weights |

The existing Anima Ref Adapter, SDXL/SD1.5 IPAdapter and LivePortrait modes
retain their previous settings and behavior. New modes use the existing single
portrait input. Choose **Check reference setup** after installing nodes and
restarting ComfyUI. This checks the installed schema, required ports and model
inventories; it does not prove weights load or inference succeeds.

Anima IP uses an Anima diffusion model, Anima Qwen encoder and Qwen Image VAE.
Krea modes use Krea 2, its Qwen3-VL encoder (`krea2` loader type) and Qwen Image
VAE. Models resolve against `UNETLoader` inventory; GGUF uses `UnetLoaderGGUF`.
These new modes require separate encoder/VAE files, rather than the existing
Anima Ref mode's embedded-checkpoint option.

Automatic file selection succeeds only for one matching installed filename.
Select exact entries when several match. A missing node, required port, file,
or unsupported schema stops rendering before submission. A failed inventory
refresh clears stale schemas. No models or nodes are installed by this update.

Identity Edit uses V2's pixel-space source preparation, the same target latent
as sampling, and grounded positive/negative prompts. The reference is placed
beside the output for restaging. Turbo starting point: 8 steps, CFG 1,
Euler/simple. Reference influence controls `ref_boost` (default 2).

ReID preserves the extension's official graph: a 384² total-pixel reference
budget, K/V caching, index-timestep-zero conditioning on both branches, and
fixed 8 steps / CFG 1 / Euler / simple. The request and raw graph both use these
values even if the general sampling fields show another value. Crop a portrait
before uploading to reduce clothing/pose carryover. Adapter strength is fixed 1.

Reference V11 wires one guide card to its stack encoder and applies AuraFlow
shift 3.14. Purpose options come from the installed node. Influence starts at
0.2. Multiple cards, concept sliders and experimental V12/V13 are not exposed.

Ordinary composer/identity LoRAs load inside the raw graph before the adapter.
Conflicting functional adapter LoRAs are rejected; matching identity/ReID
adapters are not loaded twice. The transport receives no additional LoRA stack.
API workflow export supports these modes with composer LoRAs disabled. Settings
round-trip through autosave and exported expression project JSON.

## Provenance

Graph wiring and adapter-schema fixtures were adapted from the current sibling
LumiSwarm checkout's `src/workflows/reference-adapters.ts` and
`tests/fixtures/reference-node-schemas.json`. Standalone substitutes concrete
project settings and its `SwarmLoadImageB64` / `SwarmSaveImageWS` transport.

- [Anima IP-Adapter](https://github.com/i5031337/comfyui-anima-ipadapter)
- [Identity Edit weights](https://huggingface.co/conradlocke/krea2-identity-edit) and [nodes](https://github.com/lbouaraba/comfyui-krea2edit)
- [ReID weights/workflow](https://huggingface.co/yijunwang2/krea2-reid) and [Ostris nodes](https://github.com/ostris/ComfyUI-Krea2-Ostris-Edit)
- [Krea Reference](https://github.com/kgilper/krea-reference)

## Checks and rollback

PASS: all four graph contracts; required nodes/ports, exact and ambiguous files,
model-family restrictions, LoRA order/conflicts/deduplication, and project
round-trip contracts. Existing Anima and expression pipeline contracts pass.
TypeScript checking and production/PWA build pass (the existing chunk-size
warning remains).

PASS: mocked Edge UI at 1440×1000, 768×800, 390×844 and 320×640: method/model
selection, setup feedback, keyboard rendering, saved influence/encoder/purpose,
single application of composer LoRAs, missing nodes and failed refreshes blocking
submission. API workflow downloads were inspected for all four modes at desktop
width. The existing Anima desktop/phone UI regression also passes. Screenshots
of all four modes were captured; desktop and narrow-phone controls were visually
reviewed. Edge required running outside the process sandbox, with direct local
networking (`--no-proxy-server`); fixtures use synthetic images and mock schemas.

NOT RUN: real GPU inference/likeness, real model-load success, native Tauri
webview, or a physical phone. The browser fixtures verify the shared web UI;
they do not establish those results. No sibling-extension files were changed.

Run `npm run test:reference-adapters`, `npm run test:anima`,
`npm run test:expressions`, and `npm run build`. Browser fixtures run with
`npm run test:reference-adapters-ui`; `PLAYWRIGHT_MODULE` may point to an existing
Playwright installation, with `PLAYWRIGHT_CHANNEL=msedge` on this workstation.
Screenshots are written to ignored `test-results/reference-adapters`.

Live GPU quality and native Tauri validation require separate execution.
Changed files: `package.json`, `src/expressions/{pipeline,studio,help}.ts`,
`docs/EXPRESSION-STUDIO.md`. Added files: `src/expressions/reference-adapters.ts`,
`src/expressions/reference-settings.ts`, `tests/reference-adapters-contract.mjs`,
`tests/reference-adapters-ui.mjs`, `tests/fixtures/reference-node-schemas.json`,
`tests/fixtures/reference-schema.mjs`, and this report. Production output is
rebuilt in ignored `dist`; no ZIP or model installation is made.

To roll back, preserve any newer work, restore only this integration's changed
source/help/package files and remove its new adapter modules, fixtures/tests
and report, then rebuild. No saved user projects or model files need deletion.
