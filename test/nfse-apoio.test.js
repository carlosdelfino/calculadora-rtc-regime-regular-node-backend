/**
 * RTC-021 — valida o port do NfseService Java (base simples, indicador de
 * operação e consultas por NBS) contra vetores dos testes de integração
 * Teste_nfse_1..5 e Teste_NfseService_CalcularBaseCalculo.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';
import { NfseApoioService } from '../src/domain/nfse-apoio.js';

const logger = [];
const app = createApplication({ logger: entry => logger.push(entry) });
const post = async (path, body) => app.fetch(new Request(`http://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const get = async path => app.fetch(new Request(`http://local${path}`));

test('RTC-021 nfse-apoio: base de cálculo reproduz o vetor oficial (70.75)', async () => {
  const res = await post('/calculadora/nfse/base-calculo', { anoFatoGerador: 2026, valorServico: '100.00', descontoIncondicional: '5.00', vCalcReeRepRes: '6.00', vCalcDedRedIBSCBS: '4.00', iss: '5.00', pis: '1.65', cofins: '7.60' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.baseCalculo, 70.75);
  assert.ok(body.nest_step);
});

test('RTC-021 nfse-apoio: componentes omitidos valem zero e ISS/PIS/COFINS fora de vigência em 2033 (90.00)', async () => {
  const res = await post('/calculadora/nfse/base-calculo', { anoFatoGerador: 2033, valorServico: '100.00', descontoIncondicional: '5.00', vCalcReeRepRes: '3.00', vCalcDedRedIBSCBS: '2.00' });
  assert.equal((await res.json()).baseCalculo, 90.00);
});

test('RTC-021 nfse-apoio: base negativa é rejeitada com a mensagem do Java', async () => {
  const res = await post('/calculadora/nfse/base-calculo', { anoFatoGerador: 2026, valorServico: '10.00', descontoIncondicional: '50.00' });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.match(body.error.message, /Base de cálculo não pode ser negativa/);
});

test('RTC-021 nfse-apoio: PIS/COFINS a partir de 2027 e ISS a partir de 2033 são rejeitados', async () => {
  const pis = await post('/calculadora/nfse/base-calculo', { anoFatoGerador: 2027, valorServico: '100.00', pis: '1.00', cofins: '2.00' });
  assert.equal(pis.status, 422);
  assert.match((await pis.json()).error.message, /COFINS, PIS/);
  const iss = await post('/calculadora/nfse/base-calculo', { anoFatoGerador: 2033, valorServico: '100.00', iss: '5.00' });
  assert.equal(iss.status, 422);
  assert.match((await iss.json()).error.message, /2033: ISS/);
});

test('RTC-021 nfse-apoio: ano anterior a 2026 é rejeitado', async () => {
  const res = await post('/calculadora/nfse/base-calculo', { anoFatoGerador: 2025, valorServico: '100.00' });
  assert.equal(res.status, 422);
  assert.match((await res.json()).error.message, /2026 ou superior/);
});

test('RTC-021 nfse-apoio: local da operação do cIndOp 100301 em 2026', async () => {
  const res = await get('/calculadora/nfse/local-operacao?cIndOp=100301&dataOcorrenciaFatoGerador=2026-01-01');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.cIndOp, '100301');
  assert.equal(body.dataOcorrenciaFatoGerador, '2026-01-01');
  assert.equal(body.codigoLocalFornecimento, 11);
  assert.equal(body.localFornecimento.includes('domicílio principal do adquirente'), true);
  assert.equal(body.codigoLocalIncidencia, 2);
  assert.equal(body.localIncidencia, 'Endereço do Tomador/Adquirente');
});

test('RTC-021 nfse-apoio: indicador inexistente retorna 404 e data inválida 422', async () => {
  assert.equal((await get('/calculadora/nfse/local-operacao?cIndOp=999999&dataOcorrenciaFatoGerador=2026-01-01')).status, 404);
  assert.equal((await get('/calculadora/nfse/local-operacao?cIndOp=12345&dataOcorrenciaFatoGerador=2026-01-01')).status, 422);
  assert.equal((await get('/calculadora/nfse/local-operacao?cIndOp=100301&dataOcorrenciaFatoGerador=2026-32-01')).status, 422);
});

test('RTC-021 nfse-apoio: indicadores vigentes em 2026 e filtro por NBS com fallback', async () => {
  const geral = await (await get('/calculadora/nfse/indicador-operacao?dataOcorrenciaFatoGerador=2026-01-01')).json();
  assert.ok(Array.isArray(geral) && geral.length > 0);
  assert.equal(geral[0].prestacaoServicoOnerosa, null);
  const nbs = await (await get('/calculadora/nfse/indicador-operacao?dataOcorrenciaFatoGerador=2026-01-01&nbs=115021000')).json();
  assert.ok(Array.isArray(nbs) && nbs.length > 0);
  assert.equal(nbs[0].cIndOp, '100301');
  assert.equal(nbs[0].prestacaoServicoOnerosa, true);
  assert.equal(nbs[0].adquirenteExterior, false);
  const inexistente = await get('/calculadora/nfse/indicador-operacao?dataOcorrenciaFatoGerador=2026-01-01&nbs=999999999');
  assert.equal(inexistente.status, 404);
});

test('RTC-021 nfse-apoio: locais de fornecimento e incidência listam e filtram', async () => {
  const fornecimento = await (await get('/calculadora/nfse/locais-fornecimento')).json();
  assert.equal(fornecimento.length, 29);
  const incidencia = await (await get('/calculadora/nfse/locais-incidencia')).json();
  assert.equal(incidencia.length, 7);
  const um = await (await get('/calculadora/nfse/locais-fornecimento?codigo=14')).json();
  assert.deepEqual(um, [{ codigo: 14, descricao: 'Localidade do imóvel' }]);
  assert.equal((await get('/calculadora/nfse/locais-fornecimento?codigo=99')).status, 422);
  const incidenciaUm = await (await get('/calculadora/nfse/locais-incidencia?codigo=3')).json();
  assert.equal(incidenciaUm[0].codigo, 3);
  assert.equal((await get('/calculadora/nfse/locais-incidencia?codigo=abc')).status, 422);
  assert.equal((await get('/calculadora/nfse/locais-incidencia?codigo=99')).status, 422);
});

test('RTC-021 nfse-apoio: validação de combinação com e sem cTribNac', async () => {
  const com = await post('/calculadora/nfse/indicador-operacao/validate', { nbs: '115021000', cClassTrib: '000001', cIndOp: '100301', cTribNac: '0101', dataOcorrenciaFatoGerador: '2026-01-01' });
  const body = await com.json();
  assert.equal(com.status, 200);
  assert.equal(body.valido, true);
  assert.equal(body.cTribNac, '0101');
  const invalida = await post('/calculadora/nfse/indicador-operacao/validate', { nbs: '999999999', cClassTrib: '999999', cIndOp: '999999', cTribNac: '9999', dataOcorrenciaFatoGerador: '2026-01-01' });
  assert.equal((await invalida.json()).valido, false);
  const obrigatorio = await post('/calculadora/nfse/indicador-operacao/validate', {});
  assert.equal(obrigatorio.status, 422);
});

test('RTC-021 nfse-apoio: situações e classificações por NBS com fallback 000001', async () => {
  const res = await get('/calculadora/nfse/situacoes-classificacoes-tributarias?nbs=115021000&data=2026-01-01');
  assert.equal(res.status, 200);
  const lista = await res.json();
  assert.ok(Array.isArray(lista) && lista.length > 0);
  assert.ok(lista.every(item => item.codigoSituacaoTributaria && item.codigoClassificacaoTributaria));
  const inexistente = await get('/calculadora/nfse/situacoes-classificacoes-tributarias?nbs=999999999&data=2026-01-01');
  assert.equal(inexistente.status, 404);
  const invalido = await get('/calculadora/nfse/situacoes-classificacoes-tributarias?nbs=12345&data=2026-01-01');
  assert.equal(invalido.status, 422);
  // NBS existente sem vínculo ativo aciona o fallback da classificação 000001 do Java.
  const nbsSemVinculo = new NfseApoioService().nbs.find(n => n[0].length === 9 && n[1] <= '2026-01-01' && (n[2] === null || n[2] >= '2026-01-01') && !new NfseApoioService().classifNbs.some(c => c[1] === n[0]));
  if (nbsSemVinculo) {
    const fb = await (await get(`/calculadora/nfse/situacoes-classificacoes-tributarias?nbs=${nbsSemVinculo[0]}&data=2026-01-01`)).json();
    assert.equal(fb.length, 1);
    assert.equal(fb[0].codigoClassificacaoTributaria, '000001');
  }
});

test('RTC-021 nfse-apoio: exige POST nos POSTs e GET nas consultas', async () => {
  assert.equal((await get('/calculadora/nfse/base-calculo')).status, 405);
  assert.equal((await post('/calculadora/nfse/local-operacao', {})).status, 405);
  assert.equal((await get('/calculadora/nfse/inexistente')).status, 404);
});

test('RTC-021 nfse-apoio: formatarCTribNac via validação com código de 6 dígitos', async () => {
  // '010101' formata para '1.01.01'; combinação inexistente deve ser inválida, não erro.
  const res = await post('/calculadora/nfse/indicador-operacao/validate', { nbs: '115021000', cClassTrib: '000001', cIndOp: '100301', cTribNac: '010101', dataOcorrenciaFatoGerador: '2026-01-01' });
  assert.equal(res.status, 200);
  assert.equal(typeof (await res.json()).valido, 'boolean');
});

test('RTC-021 nfse-apoio: logs não carregam códigos nem parâmetros fiscais', () => {
  const texto = JSON.stringify(logger);
  assert.equal(/115021000|100301|70\.75/.test(texto), false);
});
