/**
 * RTC-019: regressão do endpoint /calculadora/pedagio contra os vetores Java.
 * Cobre o vetor oficial de PedagioServiceTest, rateio por maior resto, validações
 * estruturais, entidades não encontradas e o catálogo de alíquotas de 2026.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';

const app = createApplication();
const entradaOficial = {
  dataHoraEmissao: '2026-06-03T03:00:00-03:00',
  ufMunicipioOrigem: 'AC',
  codigoMunicipioOrigem: 1200013,
  cst: '000',
  cClassTrib: '000002',
  baseCalculo: 200,
  trechos: [
    { numero: 1, uf: 'AC', municipio: 1200013, extensao: 10 },
    { numero: 2, uf: 'AC', municipio: 1200054, extensao: 20 },
    { numero: 3, uf: 'AL', municipio: 2700102, extensao: 30 },
    { numero: 4, uf: 'AL', municipio: 2700201, extensao: 40 },
  ],
};

async function post(path, body) {
  const response = await app.fetch(new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  return { response, json: await response.json() };
}

// RTC-019: vetor oficial de PedagioServiceTest (entradas/pedagio/entrada.json).
test('pedagio: vetor oficial com quatro trechos e totais Java', async () => {
  const { response, json } = await post('/calculadora/pedagio', entradaOficial);
  assert.equal(response.status, 200);
  assert.equal(json.municipioOrigem, 1200013);
  assert.equal(json.baseCalculo, 200);
  assert.equal(json.extensaoTotal, 100);
  assert.equal(json.trechos.length, 4);
  const esperado = [
    { numero: 1, municipio: 1200013, extensao: 10, cbs: [0.9, 0.09, 0.18], uf: [0.1, 0.01, 0.02] },
    { numero: 2, municipio: 1200054, extensao: 20, cbs: [0.9, 0.18, 0.36], uf: [0.1, 0.02, 0.04] },
    { numero: 3, municipio: 2700102, extensao: 30, cbs: [0.9, 0.27, 0.54], uf: [0.1, 0.03, 0.06] },
    { numero: 4, municipio: 2700201, extensao: 40, cbs: [0.9, 0.36, 0.72], uf: [0.1, 0.04, 0.08] },
  ];
  for (const [i, esp] of esperado.entries()) {
    const trecho = json.trechos[i];
    assert.equal(trecho.numero, esp.numero);
    assert.equal(trecho.municipio, esp.municipio);
    assert.equal(trecho.extensaoTrecho, esp.extensao);
    assert.deepEqual([trecho.cbs.aliquota, trecho.cbs.aliquotaEfetiva, trecho.cbs.tributoCalculado], esp.cbs);
    assert.deepEqual([trecho.ibsEstadual.aliquota, trecho.ibsEstadual.aliquotaEfetiva, trecho.ibsEstadual.tributoCalculado], esp.uf);
    assert.deepEqual([trecho.ibsMunicipal.aliquota, trecho.ibsMunicipal.tributoCalculado], [0, 0]);
  }
  assert.deepEqual(json.total.cbsTotal, { baseCalculo: 200, valorApurado: 1.8, valorDevido: 1.8, valorTributo: 1.8 });
  assert.deepEqual(json.total.ibsEstadualTotal, { baseCalculo: 200, valorApurado: 0.2, valorDevido: 0.2, valorTributo: 0.2 });
  assert.deepEqual(json.total.ibsMunicipalTotal, { baseCalculo: 200, valorApurado: 0, valorDevido: 0, valorTributo: 0 });
  assert.equal(response.headers.get('x-warning-dados-simulados'), null);
  assert.ok(json.nest_step);
});

// RTC-019: maior resto — centavos faltantes vão às parcelas de maior resto.
test('pedagio: rateio distribui centavos pelo maior resto e fecha o total', async () => {
  const { response, json } = await post('/calculadora/pedagio', {
    ...entradaOficial,
    baseCalculo: '33.33',
    trechos: [
      { numero: 1, uf: 'AC', municipio: 1200013, extensao: 1 },
      { numero: 2, uf: 'AC', municipio: 1200054, extensao: 1 },
      { numero: 3, uf: 'AL', municipio: 2700102, extensao: 1 },
    ],
  });
  assert.equal(response.status, 200);
  const cbs = json.trechos.map(t => t.cbs.tributoCalculado);
  assert.deepEqual(cbs, [0.1, 0.1, 0.1]);
  assert.equal(json.total.cbsTotal.valorApurado, 0.3);
});

// RTC-019: trechos fora de ordem saem ordenados pelo número.
test('pedagio: trechos são ordenados pelo número', async () => {
  const { response, json } = await post('/calculadora/pedagio', {
    ...entradaOficial,
    trechos: [
      { numero: 2, uf: 'AC', municipio: 1200054, extensao: 20 },
      { numero: 1, uf: 'AC', municipio: 1200013, extensao: 10 },
    ],
  });
  assert.equal(response.status, 200);
  assert.deepEqual(json.trechos.map(t => t.numero), [1, 2]);
});

// RTC-019: validações estruturais e de catálogo do Java.
test('pedagio: rejeita número de trecho duplicado', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, trechos: [entradaOficial.trechos[0], entradaOficial.trechos[0]] });
  assert.equal(response.status, 422);
  assert.equal(json.error.code, 'INVALID_INPUT');
});

test('pedagio: rejeita número de trecho zero e negativo', async () => {
  for (const numero of [0, -1]) {
    const { response } = await post('/calculadora/pedagio', { ...entradaOficial, trechos: [{ ...entradaOficial.trechos[0], numero }] });
    assert.equal(response.status, 422);
  }
});

test('pedagio: rejeita UF do município de origem divergente', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, ufMunicipioOrigem: 'AL' });
  assert.equal(response.status, 404);
  assert.equal(json.error.code, 'MUNICIPIO_NAO_PERTENCE_UF');
});

test('pedagio: rejeita município de origem inexistente', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, codigoMunicipioOrigem: 1299999 });
  assert.equal(response.status, 404);
  assert.equal(json.error.code, 'MUNICIPIO_NAO_ENCONTRADO');
});

test('pedagio: rejeita UF de trecho divergente do município', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, trechos: [{ numero: 1, uf: 'AL', municipio: 1200013, extensao: 10 }] });
  assert.equal(response.status, 404);
  assert.equal(json.error.code, 'MUNICIPIO_NAO_PERTENCE_UF');
});

test('pedagio: rejeita município de trecho inexistente', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, trechos: [{ numero: 1, uf: 'AC', municipio: 1299999, extensao: 10 }] });
  assert.equal(response.status, 404);
  assert.equal(json.error.code, 'MUNICIPIO_NAO_ENCONTRADO');
});

test('pedagio: rejeita UF inexistente em trecho', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, trechos: [{ numero: 1, uf: 'ZZ', municipio: 1200013, extensao: 10 }] });
  assert.equal(response.status, 404);
  assert.equal(json.error.code, 'MUNICIPIO_NAO_PERTENCE_UF');
});

test('pedagio: rejeita extensão total zero', async () => {
  const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, trechos: [{ numero: 1, uf: 'AC', municipio: 1200013, extensao: 0 }] });
  assert.equal(response.status, 422);
  assert.equal(json.error.code, 'EXTENSAO_TOTAL_ZERO');
});

test('pedagio: data fora da vigência do catálogo retorna alíquota não encontrada', async () => {
  for (const dataHoraEmissao of ['2025-06-03T03:00:00-03:00', '2027-01-01T09:50:05-03:00']) {
    const { response, json } = await post('/calculadora/pedagio', { ...entradaOficial, dataHoraEmissao });
    assert.equal(response.status, 404);
    assert.equal(json.error.code, 'ALIQUOTA_NAO_ENCONTRADA');
  }
});

test('pedagio: rejeita entradas estruturalmente inválidas', async () => {
  const casos = [
    [{ ...entradaOficial, baseCalculo: '200.005' }, 'baseCalculo com mais de 2 casas'],
    [{ ...entradaOficial, trechos: [] }, 'trechos vazios'],
    [{ ...entradaOficial, extra: 1 }, 'campo desconhecido'],
    [{ ...entradaOficial, dataHoraEmissao: '2026-06-03' }, 'data sem fuso'],
    [{ ...entradaOficial, cst: '00' }, 'cst curto'],
    [{ ...entradaOficial, cClassTrib: '00002' }, 'cClassTrib curto'],
  ];
  for (const [body] of casos) {
    const { response } = await post('/calculadora/pedagio', body);
    assert.equal(response.status, 422, JSON.stringify(body));
  }
});

test('pedagio: exige POST', async () => {
  const response = await app.fetch(new Request('http://localhost/calculadora/pedagio'));
  assert.equal(response.status, 405);
});

test('pedagio: município do exterior pertence à UF EX', async () => {
  const { response, json } = await post('/calculadora/pedagio', {
    ...entradaOficial,
    codigoMunicipioOrigem: 9999999,
    ufMunicipioOrigem: 'EX',
    trechos: [{ numero: 1, uf: 'EX', municipio: 9999999, extensao: 10 }],
  });
  assert.equal(response.status, 200);
  assert.equal(json.trechos[0].cbs.tributoCalculado, 1.8);
});
