/**
 * Verifica os contratos dos adaptadores e o transporte Node real.
 * Protege a portabilidade e as fronteiras de entrega de arquivos públicos.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeServer, createFileAssets } from '../src/adapters/node.js';
import worker from '../src/adapters/worker.js';
import vercel from '../api/index.js';
import { createApplication } from '../src/http/application.js';

const input = { anoFatoGerador: 2027, valorBem: '100.00', ajusteAcrescimos: '10.00', juros: '5.00', icms: '15.00' };

test('RTC-008 mesmos resultados nas entradas Worker e Vercel', async () => {
  for (const adapter of [worker, vercel]) {
    const response = await adapter.fetch(new Request('http://localhost/calculadora/base-calculo/is-mercadorias', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }), {});
    assert.equal(response.status, 200);
    assert.equal((await response.json()).baseCalculo, '100.00');
  }
  const response = await worker.fetch(new Request('http://localhost/'), { ASSETS: { fetch: async () => new Response('<html>SPA</html>') } });
  assert.equal(await response.text(), '<html>SPA</html>');
});

test('RTC-008 RTC-012 base unificada conserva contrato e rejeições em Worker/Vercel', async () => {
  for (const adapter of [worker, vercel]) {
    const send = body => adapter.fetch(new Request('http://localhost/calculadora/base-calculo/base-calculo-unificada', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), {});
    const response = await send({ anoFatoGerador: 2026, tipoDocumento: 65, natureza: 'bem', vProd: '1.015', vII: '50' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.baseRG, '1.02');
    assert.equal(body.avisos.length, 1);
    assert.ok(body.nest_step);
    assert.equal((await send({ anoFatoGerador: 2026, tipoDocumento: 57, natureza: 'bem' })).status, 422);
  }
});

test('RTC-049 geração BPe preserva contrato em Worker e Vercel', async () => {
  for (const adapter of [worker, vercel]) {
    const send = body => adapter.fetch(new Request('http://localhost/calculadora/xml/generate?tipo=bpe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), {});
    const response = await send({ objetos: [{ tribCalc: { IBSCBS: { CST: '000', cClassTrib: '000001' } } }] });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.xml, /<infBPe xmlns=/);
    assert.ok(body.nest_step);
    assert.equal((await send({ objetos: [] })).status, 422);
  }
});

test('RTC-007 assets restringem caminhos, symlinks e fallback ao HTML', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'rtc-assets-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const publicDir = join(directory, 'public');
  await mkdir(publicDir);
  await writeFile(join(publicDir, 'index.html'), '<html>SPA</html>');
  await writeFile(join(publicDir, 'app.js'), 'export {};');
  await writeFile(join(directory, 'private.txt'), 'fixture fora da pasta pública');
  await symlink(join(directory, 'private.txt'), join(publicDir, 'escape.txt'));
  const assets = createFileAssets(publicDir);
  const get = (path, options) => assets.fetch(new Request(`http://localhost${path}`, options));
  assert.equal(await (await get('/')).text(), '<html>SPA</html>');
  assert.equal((await get('/app.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await get('/app.js', { method: 'HEAD' })).body, null);
  assert.equal((await get('/exemplos', { headers: { accept: 'text/html' } })).status, 200);
  for (const path of ['/escape.txt', '/missing.js', '/%', '/%00', '/.env', '/%2e%2e%2fprivate.txt']) assert.equal((await get(path)).status, 404);
  assert.equal((await get('/exemplos')).status, 404);
});

test('RTC-004 fronteiras HTTP e falha interna não vazam implementação', async () => {
  const app = createApplication({ logger: () => {}, service: { describe: () => ({ inicio: 2026, campos: [] }), calculate: () => { throw new Error('PRIVATE DIAGNOSTIC'); } } });
  const response = await app.fetch(new Request('http://localhost/calculadora/base-calculo/is-mercadorias', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
  assert.equal(response.status, 500);
  assert.equal((await response.text()).includes('PRIVATE'), false);
  const normal = createApplication({ logger: () => {} });
  assert.equal((await normal.fetch(new Request('http://localhost/health', { method: 'HEAD' }))).body, null);
  for (const path of ['/swagger', '/redoc']) {
    assert.equal((await normal.fetch(new Request(`http://localhost${path}`))).status, 200);
  }
});

test('RTC-007 servidor HTTP real processa requisições e protege arquivos privados', async t => {
  const server = createNodeServer({ logger: () => {} });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${origin}/calculadora/base-calculo/cbs-ibs-mercadorias`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  assert.equal((await response.json()).baseCalculo, '100.00');
  for (const path of ['/.env', '/%2eenv', '/assets/inexistente.js', '/calculadora/unknown']) {
    assert.equal((await fetch(`${origin}${path}`)).status, 404);
  }
});
