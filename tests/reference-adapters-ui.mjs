import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import { openExpressionSettings, closeExpressionSettings } from './fixtures/expression-settings.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const fixture = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body><div id="host"></div><script type="module">
import '/src/styles.css'; import { ExpressionStudio } from '/src/expressions/studio.ts'; import { defaultSheet } from '/src/expressions/pipeline.ts'; import { schema } from '/tests/fixtures/reference-schema.mjs';
window.calls=[];window.notices=[];window.missing=false;window.probeFail=false;
const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const reference=canvas.toDataURL();
window.studio=new ExpressionStudio({models:()=>[{name:'portrait.safetensors',architecture:'sdxl'},{name:'anima.safetensors',architecture:'anima'},{name:'krea2_turbo.safetensors',architecture:'krea-2'}],params:()=>[{id:'sampler',values:['euler']},{id:'scheduler',values:['normal','simple']},{id:'useipadapter',values:['PLUS (high strength)']}],busy:()=>false,connected:()=>true,
captureLoras:()=>[{id:'style',name:'style.safetensors',enabled:true,weight:.8,useTrigger:true,triggerPhrase:'soft light'}],
probe:async()=>{await new Promise(resolve=>setTimeout(resolve,100));if(window.probeFail)throw new Error('fixture disconnected');const result=structuredClone(schema);if(window.missing)delete result.Krea2OstrisEditModelPatch;return result;},save:async()=>{},notify:message=>notices.push(message),
generate:async(request,loras,progress)=>{calls.push({request,loras});progress(.5);await new Promise(resolve=>setTimeout(resolve,50));return {image:reference,path:'',seed:request.seed};}});
await studio.mount(document.querySelector('#host'));
if(!studio.project.reference){const p=defaultSheet();p.refine.mode=p.backgroundRemoval.mode='off';p.tiles=p.tiles.slice(0,1);studio.project={...p,reference,model:'portrait.safetensors'};}
studio.draw();window.ready=true;
</script></body></html>`;
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, plugins: [{ name: 'reference-fixture', configureServer(server) { server.middlewares.use('/__reference_contract', (_req, res) => { res.setHeader('content-type', 'text/html'); res.end(fixture); }); } }] });
let browser;
try {
  console.log("Starting reference UI fixture");
  await server.listen();
  console.log("Fixture listening");
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true, args: ['--no-proxy-server'] });
  console.log('Browser launched');
  await mkdir('test-results/reference-adapters', { recursive: true });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 768, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    console.log("Viewport", viewport.width);
    const context = await browser.newContext({ viewport }); const page = await context.newPage();
    page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(60000);
    page.on('requestfailed', request => console.log('Request failed',request.url(),request.failure()));
    const errors = []; page.on('pageerror', error => errors.push(String(error)));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__reference_contract`, {waitUntil:'domcontentloaded'}); await page.waitForFunction(() => window.ready, null, {timeout:30000}).catch(error => { throw new Error(errors.join('\n') || String(error)); });
    await openExpressionSettings(page, 'Rendering');
    const engine = page.getByLabel('Render method', { exact: true });
    const report = page.locator('[data-reference-report]');
    const expected = { 'anima-ipadapter': 'AnimaIPAdapterApply', 'krea-identity': 'Krea2EditModelPatch', 'krea-reid': 'Krea2OstrisEditModelPatch', 'krea-reference': 'KGKrea2ImageGuideCardV11' };
    for (const [method, node] of Object.entries(expected)) {
      console.log("Selecting", method);
      await engine.selectOption(method);
      assert.equal(await page.locator('[data-pipeline-part="reference"]').isVisible(), true);
      assert.equal(await page.locator('[data-setting="model"]').inputValue(), method === 'anima-ipadapter' ? 'anima.safetensors' : 'krea2_turbo.safetensors');
      await page.getByRole('button', { name: 'Check reference setup', exact: true }).click();
      await page.waitForFunction(() => !window.studio.setupBusy);
      assert.equal(await report.getAttribute('data-state'), 'ready', await report.textContent());
      await page.locator('[data-pipeline-part="reference"]').screenshot({ path: `test-results/reference-adapters/${method}-${viewport.width}.png` });
      assert.equal(await page.locator('[data-reference-purpose]').isVisible(), method === 'krea-reference');
      assert.equal(await page.locator('[data-reference-weights]').isVisible(), method !== 'krea-reference');
      assert.equal(await page.locator('[data-reference-strength]').isVisible(), method !== 'krea-reid');
      await openExpressionSettings(page, 'Character'); await page.locator('[data-setting="useLoras"]').check();
      await closeExpressionSettings(page);
      await page.evaluate(() => { studio.project.tiles[0].image=''; studio.project.tiles[0].path=''; studio.draw(); });
      const before = await page.evaluate(() => calls.length);
      await page.getByRole('button', { name: 'Render missing', exact: true }).focus(); await page.keyboard.press('Enter');
      await page.waitForFunction(n => calls.length === n + 1 && !studio.busy, before);
      const call = await page.evaluate(() => calls.at(-1)); const graph = JSON.parse(call.request.comfyworkflowraw);
      assert.ok(Object.values(graph).some(value => value.class_type === node));
      assert.equal(Object.values(graph).filter(value => value.class_type === 'LoraLoader').length, 1);
      assert.deepEqual(call.loras, [], 'Raw graph owns the LoRA stack');
      if (method === 'krea-reid') { assert.equal(call.request.steps, 8); assert.equal(call.request.cfgscale, 1); assert.equal(call.request.scheduler, 'simple'); }
      await openExpressionSettings(page, 'Rendering');
    }
    if (viewport.width === 1440) {
      await openExpressionSettings(page, 'Character'); await page.locator('[data-setting="useLoras"]').uncheck();
      await openExpressionSettings(page, 'Rendering');
      await page.locator('[data-generate-disclosure="backend"] > summary').click();
      for (const method of Object.keys(expected)) {
        await engine.selectOption(method);
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export API workflow', exact: true }).click();
        const file = await downloaded;
        const graph = JSON.parse(await readFile(await file.path(), 'utf8'));
        assert.ok(Object.values(graph).some(value => value.class_type === expected[method]));
      }
      await page.locator('[data-generate-disclosure="backend"] > summary').click();
    }
    await page.locator('[data-setting="referencePurpose"]').selectOption('balanced');
    await page.locator('[data-setting="referenceStrength"]').fill('0.35');
    await page.locator('[data-setting="referenceTextEncoder"]').selectOption('qwen3vl_4b_bf16.safetensors');
    await page.waitForTimeout(350); await page.reload(); await page.waitForFunction(() => window.ready, null, {timeout:30000}).catch(error => { throw new Error(errors.join('\n') || String(error)); });
    await openExpressionSettings(page, 'Rendering');
    assert.equal(await engine.inputValue(), 'krea-reference');
    assert.equal(await page.locator('[data-setting="referencePurpose"]').inputValue(), 'balanced');
    assert.equal(await page.locator('[data-setting="referenceStrength"]').inputValue(), '0.35');
    assert.equal(await page.locator('[data-setting="referenceTextEncoder"]').inputValue(), 'qwen3vl_4b_bf16.safetensors');
    await page.locator('[data-pipeline-part="reference"]').screenshot({ path: `test-results/reference-adapters/controls-${viewport.width}.png` });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await engine.selectOption('krea-reid');
    await page.evaluate(() => { missing=true;studio.project.tiles[0].image='';studio.draw(); });
    await closeExpressionSettings(page);
    await page.getByRole('button', { name: 'Render missing', exact: true }).click(); await page.waitForFunction(() => !studio.busy);
    assert.equal(await page.evaluate(() => calls.length), 0);
    assert.match(await page.locator('.expression-run-status').textContent(), /Krea2OstrisEditModelPatch/);
    await page.evaluate(() => {missing=false;probeFail=true;});
    await page.getByRole('button', { name: 'Render missing', exact: true }).click(); await page.waitForFunction(() => !studio.busy);
    assert.equal(await page.evaluate(() => calls.length), 0);
    assert.match(await report.textContent(), /fixture disconnected/);
    await openExpressionSettings(page, 'Rendering');
    await engine.selectOption('ipadapter'); assert.equal(await page.locator('[data-setting="model"]').inputValue(), 'portrait.safetensors');
    assert.equal(await page.locator('[data-pipeline-part="reference"]').isVisible(), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS reference adapter controls, keyboard render, persistence, LoRA transport and missing/stale-node guards at 1440/768/390/320px');
} finally { await browser?.close(); await server.close(); }
