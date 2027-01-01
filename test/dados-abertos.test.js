/**
 * Cobre o subconjunto de dados abertos portado do DadosAbertosService Java:
 * localidades, nomenclaturas NCM/NBS e NBS aplicáveis por classificação.
 * Usa o catálogo versionado real gerado do Flyway SQL.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';

const app = createApplication({ logger: () => {} });
const get = (path, method = 'GET') => app.fetch(new Request(`http://localhost${path}`, { method }));

test('RTC-023 dados-abertos: UFs e municípios por UF com cache público', async () => {
  const ufs = await get('/calculadora/dados-abertos/ufs');
  assert.equal(ufs.status, 200);
  assert.equal(ufs.headers.get('cache-control'), 'public, max-age=3600');
  const lista = await ufs.json();
  assert.equal(lista.length, 28);
  const acre = lista.find(u => u.sigla === 'AC');
  assert.deepEqual(acre, { codigo: 12, sigla: 'AC', nome: 'ACRE' });
  const municipios = await get('/calculadora/dados-abertos/ufs/municipios?siglaUf=AC');
  const cidades = await municipios.json();
  assert.equal(municipios.status, 200);
  assert.equal(municipios.headers.get('cache-control'), 'public, max-age=3600');
  assert.deepEqual(cidades[0], { codigo: 1200013, nome: 'Acrelândia' });
  assert.ok(cidades.every(m => typeof m.codigo === 'number' && typeof m.nome === 'string'));
  const vazio = await (await get('/calculadora/dados-abertos/ufs/municipios?siglaUf=ZZ')).json();
  assert.deepEqual(vazio, []);
});

test('RTC-023 dados-abertos: consulta NCM com hierarquia, alíquota IS e warning', async () => {
  const resposta = await get('/calculadora/dados-abertos/ncm?ncm=24021000&data=2027-03-01');
  assert.equal(resposta.status, 200);
  const ncm = await resposta.json();
  assert.equal(ncm.tributadoPeloImpostoSeletivo, true);
  assert.equal(ncm.temAliquotaAdRem, true);
  // afterMigrate do Java anula os valores do IS (não definidos em lei): existe registro ad rem, sem valor.
  assert.equal(ncm.aliquotaAdRem, null);
  assert.equal(ncm.unidade, 'VN');
  assert.ok(ncm.capitulo && ncm.posicao && ncm.subitem);
  const antes = await (await get('/calculadora/dados-abertos/ncm?ncm=24021000&data=2026-06-01')).json();
  assert.equal(antes.tributadoPeloImpostoSeletivo, false);
  assert.equal(antes.temAliquotaAdRem, false);
  const simulado = await get('/calculadora/dados-abertos/ncm?ncm=24021000&data=2027-03-02');
  assert.equal(simulado.headers.get('x-warning-dados-simulados'), '1');
  const corpo = await simulado.json();
  assert.equal(corpo.nest_step !== undefined, true);
  assert.equal(corpo.warningDadosSimulados, undefined);
});

test('RTC-023 dados-abertos: NCM inexistente ou inválido', async () => {
  const inexistente = await get('/calculadora/dados-abertos/ncm?ncm=99999999&data=2026-01-01');
  assert.equal(inexistente.status, 404);
  assert.equal((await inexistente.json()).error.code, 'NCM_NAO_ENCONTRADA');
  const invalido = await get('/calculadora/dados-abertos/ncm?ncm=24a21&data=2026-01-01');
  assert.equal(invalido.status, 422);
  const semParam = await get('/calculadora/dados-abertos/ncm?data=2026-01-01');
  assert.equal(semParam.status, 422);
  const dataRuim = await get('/calculadora/dados-abertos/ncm?ncm=24021000&data=2026-13-40');
  assert.equal(dataRuim.status, 422);
});

test('RTC-023 dados-abertos: NCMs vigentes só com 8 dígitos e ordenados', async () => {
  const resposta = await get('/calculadora/dados-abertos/ncm/vigentes?data=2026-06-01');
  const lista = await resposta.json();
  assert.ok(lista.length > 1000);
  assert.ok(lista.every(n => /^\d{8}$/.test(n.ncm) && typeof n.descricao === 'string'));
  assert.deepEqual([...lista].sort((a, b) => a.ncm.localeCompare(b.ncm)).map(n => n.ncm), lista.map(n => n.ncm));
  assert.equal((await get('/calculadora/dados-abertos/ncm/vigentes')).status, 422);
});

test('RTC-023 dados-abertos: consulta NBS com hierarquia e sem tributação IS', async () => {
  const resposta = await get('/calculadora/dados-abertos/nbs?nbs=115021000&data=2026-01-01');
  assert.equal(resposta.status, 200);
  const nbs = await resposta.json();
  assert.equal(nbs.tributadoPeloImpostoSeletivo, false);
  assert.equal(nbs.temAliquotaAdValorem, false);
  assert.equal(nbs.aliquotaAdValorem, null);
  assert.ok(nbs.item);
  assert.equal(resposta.headers.get('x-warning-dados-simulados'), null);
  const inexistente = await get('/calculadora/dados-abertos/nbs?nbs=999999999&data=2026-01-01');
  assert.equal(inexistente.status, 404);
  assert.equal((await inexistente.json()).error.code, 'NBS_NAO_ENCONTRADA');
});

test('RTC-023 dados-abertos: lista de NBS vigentes e NBS aplicáveis por cClassTrib', async () => {
  const lista = await (await get('/calculadora/dados-abertos/nbs/lista?data=2026-01-01')).json();
  assert.ok(lista.length > 200);
  assert.ok(lista.every(n => /^\d{9}$/.test(n.codigo)));
  const aplicaveis = await get('/calculadora/dados-abertos/nbs-aplicaveis?cClassTrib=000001&data=2026-01-01');
  const corpo = await aplicaveis.json();
  assert.equal(aplicaveis.status, 200);
  assert.deepEqual(corpo, lista);
  const vinculada = await (await get('/calculadora/dados-abertos/nbs-aplicaveis?cClassTrib=200028&data=2026-01-01')).json();
  assert.ok(vinculada.length > 0 && vinculada.length < lista.length);
  const semNbs = await get('/calculadora/dados-abertos/nbs-aplicaveis?cClassTrib=000003&data=2026-01-01');
  assert.equal(semNbs.status, 200);
  assert.deepEqual(await semNbs.json(), []);
  const inexistente = await get('/calculadora/dados-abertos/nbs-aplicaveis?cClassTrib=999999&data=2026-01-01');
  assert.equal(inexistente.status, 404);
  assert.equal((await inexistente.json()).error.code, 'CLASSIFICACAO_NAO_ENCONTRADA');
});

test('RTC-023 dados-abertos: exige GET e mantém no-store nas consultas sem cache', async () => {
  assert.equal((await get('/calculadora/dados-abertos/ufs', 'POST')).status, 405);
  assert.equal((await get('/calculadora/dados-abertos/ncm?ncm=24021000&data=2026-06-01')).headers.get('cache-control'), 'no-store');
  assert.equal((await get('/calculadora/dados-abertos/inexistente')).status, 404);
});
