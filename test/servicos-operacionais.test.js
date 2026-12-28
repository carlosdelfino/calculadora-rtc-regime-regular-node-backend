/**
 * Cobre os serviços operacionais portados do Java: catálogo de erros
 * REG/CAL/VAL (ErroService), URL de download por plataforma (DownloadService)
 * e comparativo de versões local × online (VersaoOfflineService).
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';
import { ErroService, DownloadService, VersaoOfflineService } from '../src/domain/servicos-operacionais.js';
import { errosRegCal, errosVal } from '../src/data/catalogo-erros.js';

const app = createApplication({ logger: () => {}, downloadService: new DownloadService({ plataformas: { windows: 'https://exemplo.com/rtc-windows.zip', linux: '' } }) });
const get = (path, method = 'GET') => app.fetch(new Request(`http://localhost${path}`, { method }));

test('RTC-030 erros: resolve códigos REG, CAL e VAL com precedência do Java', async () => {
  const erro = new ErroService();
  assert.equal(errosRegCal.length + errosVal.length, erro.porCodigo.size);
  for (const codigo of ['REG-001', 'REG-038', 'CAL-001', 'CAL-999', 'VAL-000', 'VAL-015']) {
    const resposta = await get(`/calculadora/observabilidade/erros?codigo=${codigo}`);
    assert.equal(resposta.status, 200, codigo);
    const corpo = await resposta.json();
    assert.equal(corpo.codigo, codigo);
    assert.ok(corpo.titulo && corpo.descricao && corpo.nest_step);
  }
  const reg005 = await (await get('/calculadora/observabilidade/erros?codigo=REG-005')).json();
  assert.equal(reg005.titulo, 'Classificação tributária não encontrada');
  // REG-017 não existe no enum Java: também não existe aqui
  assert.equal((await get('/calculadora/observabilidade/erros?codigo=REG-017')).status, 404);
  assert.equal((await get('/calculadora/observabilidade/erros?codigo=XYZ-1')).status, 404);
  assert.equal((await get('/calculadora/observabilidade/erros')).status, 404);
  assert.equal((await get('/calculadora/observabilidade/erros?codigo=REG-005', 'POST')).status, 405);
});

test('RTC-030 download: resolve plataforma, 204 sem URL e 404 desconhecida', async () => {
  const resposta = await get('/calculadora/download/url?platform=Windows');
  assert.equal(resposta.status, 200);
  assert.equal((await resposta.json()).downloadUrl, 'https://exemplo.com/rtc-windows.zip');
  assert.equal((await get('/calculadora/download/url?platform=linux')).status, 204);
  const desconhecida = await get('/calculadora/download/url?platform=msdos');
  assert.equal(desconhecida.status, 404);
  assert.match((await desconhecida.json()).error.message, /windows.*linux|linux.*windows/);
  assert.equal((await get('/calculadora/download/url')).status, 404);
  assert.equal((await get('/calculadora/download/url?platform=%20%20')).status, 404);
  assert.equal((await get('/calculadora/download/url?platform=windows', 'POST')).status, 405);
  const allow = (await get('/calculadora/download/url?platform=windows', 'POST')).headers.get('allow');
  assert.equal(allow, 'GET, HEAD');
});

test('RTC-030 download: mapa vazio devolve 404 para qualquer plataforma', async () => {
  const vazio = new DownloadService();
  assert.throws(() => vazio.resolveDownloadUrl('windows'), /Plataformas disponíveis:/);
  const servico = new DownloadService({ plataformas: { Desktop: 'https://a.b/c' } });
  assert.deepEqual(servico.resolveDownloadUrl(' desktop '), { platform: 'Desktop', downloadUrl: 'https://a.b/c' });
});

test('RTC-030 versao status: compara semver, banco e data; absorve falha remota', async () => {
  const local = () => ({ versaoDb: 'V0074', dataVersaoDb: '2026-11-26 00:00:00' });
  const remota = { versaoApp: '0.9.0', versaoDb: 'V0074', dataVersaoDb: '2026-11-26 00:00:00' };
  const igual = await new VersaoOfflineService({ versaoApp: '0.9.0', versaoLocal: local, consultarRemota: async () => remota }).verificarVersao();
  assert.deepEqual({ app: igual.aplicacaoAtualizada, db: igual.dbAtualizada, data: igual.dataDbAtualizada }, { app: true, db: true, data: true });
  // versões -SNAPSHOT comparam só o núcleo semver, como extrairSemver do Java
  const snapshot = await new VersaoOfflineService({ versaoApp: '0.9.0-SNAPSHOT-abc', versaoLocal: local, consultarRemota: async () => remota }).verificarVersao();
  assert.equal(snapshot.aplicacaoAtualizada, true);
  const velha = await new VersaoOfflineService({ versaoApp: '0.8.0', versaoLocal: () => ({ versaoDb: 'V0073', dataVersaoDb: '2026-11-01' }), consultarRemota: async () => remota }).verificarVersao();
  assert.deepEqual({ app: velha.aplicacaoAtualizada, db: velha.dbAtualizada, data: velha.dataDbAtualizada }, { app: false, db: false, data: false });
  const falha = await new VersaoOfflineService({ versaoApp: '0.9.0', versaoLocal: local, consultarRemota: async () => { throw new Error('rede'); } }).verificarVersao();
  assert.equal(falha.versaoAplicacaoRemota, null);
  assert.equal(falha.aplicacaoAtualizada, false);
  assert.equal(falha.dbAtualizada, false); // remota nula não pode confirmar igualdade, como no Java
  const semRemota = await new VersaoOfflineService({ versaoApp: 'x.y.z', versaoLocal: local }).verificarVersao();
  assert.equal(semRemota.dbAtualizada, false);
});

test('RTC-030 versao status via HTTP: campos do VersaoOfflineOutput e nest_step', async () => {
  const appLocal = createApplication({ logger: () => {}, versaoOfflineService: new VersaoOfflineService({ versaoApp: '0.9.0', versaoLocal: () => ({ versaoDb: 'V0074', dataVersaoDb: '2026-11-26' }), consultarRemota: async () => ({ versaoApp: '0.9.1', versaoDb: 'V0074', dataVersaoDb: '2026-11-26' }) }) });
  const resposta = await appLocal.fetch(new Request('http://localhost/versao/status'));
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.equal(corpo.versaoAplicacaoLocal, '0.9.0');
  assert.equal(corpo.versaoAplicacaoRemota, '0.9.1');
  assert.equal(corpo.aplicacaoAtualizada, false);
  assert.equal(corpo.dbAtualizada, true);
  assert.equal(corpo.dataDbAtualizada, true);
  assert.ok(corpo.nest_step);
  assert.equal((await appLocal.fetch(new Request('http://localhost/versao/status', { method: 'POST' }))).status, 405);
});

test('RTC-047 tipos XML: listas de geração e validação conforme o enum Java', async () => {
  const app = createApplication({ logger: () => {} });
  const geracao = await app.fetch(new Request('http://localhost/calculadora/xml/generate'));
  assert.equal(geracao.status, 200);
  const g = await geracao.json();
  assert.deepEqual(g.tipos.map(t => t.mnemonico), ['nfe', 'nfce', 'cte', 'cte-simplificado', 'bpe', 'bpe-tm', 'nf3e']);
  assert.equal(g.tipos.every(t => t.nome && t.versaoNotaTecnica), true);
  const validacao = await app.fetch(new Request('http://localhost/calculadora/xml/validate'));
  const v = await validacao.json();
  assert.equal(v.tipos.length, 8); // inclui nfse, exclusiva da validação
  assert.ok(v.tipos.some(t => t.mnemonico === 'nfse'));
  assert.ok(g.nest_step && v.nest_step);
  // POST ainda não portado: informa pendência via 405.
  assert.equal((await app.fetch(new Request('http://localhost/calculadora/xml/generate', { method: 'POST' }))).status, 405);
});
