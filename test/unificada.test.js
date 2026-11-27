/**
 * Valida a segunda fatia contra os vetores e o catálogo de bases do Java.
 * Exercita seleção contextual e arredondamento sem chamadas externas.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';
import { FiscalDecimal } from '../src/domain/fiscal-decimal.js';

const context = { anoFatoGerador: 2026, tipoDocumento: 55, natureza: 'bem' };
const service = ServiceFactory.createBaseUnificada();

test('RTC-009 reproduz vetores NF-e, NFC-e, serviço e base negativa do Java', () => {
  assert.deepEqual(service.calculate({ ...context, vProd: '1000', vFrete: '50', vSeg: '20', vDesc: '40', vICMS: '180' }), { baseRG: '850.00', baseIS: '850.00', baseSN: '1030.00', avisos: [] });
  const nfce = service.calculate({ ...context, tipoDocumento: 65, vProd: '1000', vFrete: '50', vII: '150', vDesc: '40', vICMS: '180', vICMSUFDest: '20' });
  assert.equal(nfce.baseRG, '830.00');
  assert.equal(nfce.avisos.length, 2);
  assert.equal(service.calculate({ ...context, natureza: 'serviço', vProd: '1000', vISSQN: '20' }).baseRG, '980.00');
  assert.equal(service.calculate({ ...context, vProd: '100', vDesc: '200' }).baseRG, '-100.00');
});

test('RTC-010 separa aplicação nas bases e vigências do catálogo Java', () => {
  const expected = { vProd: [10, 10, 10], vFrete: [10, 10, 10], vSeg: [10, 10, 10], vOutro: [10, 10, 10], vII: [10, 10, 0], vIS: [10, 0, 10], vDesc: [-10, -10, -10], vPIS: [-10, -10, 0], vCOFINS: [-10, -10, 0], vICMS: [-10, -10, 0], vICMSUFDest: [-10, -10, 0], vFCP: [-10, -10, 0], vFCPUFDest: [-10, -10, 0], vICMSMono: [-10, -10, 0], vISSQN: [-10, -10, 0] };
  for (const [field, bases] of Object.entries(expected)) {
    const result = service.calculate({ ...context, anoFatoGerador: field === 'vIS' ? 2027 : 2026, natureza: field === 'vISSQN' ? 'servico' : 'bem', [field]: '10' });
    assert.deepEqual([result.baseRG, result.baseIS, result.baseSN], bases.map(value => value.toFixed(2)), field);
  }
  assert.equal(service.calculate({ ...context, anoFatoGerador: 2027, vPIS: '10' }).baseRG, '0.00');
  assert.equal(service.calculate({ ...context, anoFatoGerador: 2032, vICMS: '10' }).baseRG, '-10.00');
  assert.equal(service.calculate({ ...context, anoFatoGerador: 2033, vICMS: '10', vProd: '50' }).baseRG, '50.00');
  assert.equal(service.calculate({ ...context, anoFatoGerador: 2034, vProd: '50' }).baseSN, '0.00');
});

test('RTC-010 avisos obedecem prioridade vigência, natureza, modelo e só para valores não zero', () => {
  const result = service.calculate({ ...context, anoFatoGerador: 2033, tipoDocumento: 65, natureza: 'servico', vICMSUFDest: '1', vII: '2', vFCPUFDest: null, vIS: '0' });
  assert.equal(result.avisos.length, 2);
  assert.match(result.avisos[0], /vII.*natureza SERVICO/);
  assert.match(result.avisos[1], /vICMSUFDest.*vigência 2026–2032/);
  assert.deepEqual(service.calculate(context).avisos, []);
  assert.deepEqual(service.calculate({ ...context, vProd: null, vIS: 0 }).avisos, []);
});

test('RTC-011 HALF_EVEN publica uma vez, preserva empate e negativos', () => {
  for (const [input, expected] of [['1.005', '1.00'], ['1.015', '1.02'], ['1.025', '1.02'], ['1.035', '1.04'], ['1.0049', '1.00'], ['1.0051', '1.01'], ['9.995', '10.00']]) {
    assert.equal(service.calculate({ ...context, vProd: input }).baseRG, expected);
    assert.equal(service.calculate({ ...context, vDesc: input }).baseRG, `-${expected}`);
  }
  assert.equal(service.calculate({ ...context, vDesc: '0.005' }).baseRG, '0.00');
  assert.equal(service.calculate({ ...context, vProd: '0.005', vFrete: '0.005' }).baseRG, '0.01');
});

test('RTC-011 operações decimais compartilhadas mantêm precisão e limites', () => {
  const exact = FiscalDecimal.parse('999999999999999999.123456789012', 'valor');
  assert.equal(FiscalDecimal.format(exact), '999999999999999999.123456789012');
  assert.equal(FiscalDecimal.format(-exact), '-999999999999999999.123456789012');
  assert.equal(FiscalDecimal.format(0n), '0.00');
  assert.equal(FiscalDecimal.publish(exact), '999999999999999999.12');
  for (const value of [null, true, '-1', '1.0000000000001', '1000000000000000000', 9007199254740992, NaN, Infinity]) assert.throws(() => FiscalDecimal.parse(value, 'valor'), error => error.details[0].field === 'valor');
});

test('RTC-009 RTC-010 rejeita contexto inválido, campos desconhecidos e valores negativos mesmo ignorados', () => {
  for (const input of [null, [], {}, { ...context, tipoDocumento: 57 }, { ...context, tipoDocumento: '55' }, { ...context, natureza: null }, { ...context, natureza: 'outro' }, { ...context, anoFatoGerador: 0 }, { ...context, anoFatoGerador: 10000 }, { ...context, componentes: {} }, { ...context, vIS: '-1' }, { ...context, vProd: true }, { ...context, vProd: '1e3' }]) assert.throws(() => service.calculate(input), error => error.code === 'INVALID_INPUT');
});

test('RTC-012 endpoint unificado, erros seguros, logs e OpenAPI integrados', async () => {
  const logs = [];
  const app = createApplication({ logger: entry => logs.push(entry) });
  const url = 'http://localhost/calculadora/base-calculo/base-calculo-unificada';
  const post = input => app.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }));
  const response = await post({ ...context, vProd: '123.45' });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.baseRG, '123.45');
  assert.ok(body.nest_step);
  const invalid = await post({ ...context, tipoDocumento: 57 });
  assert.equal(invalid.status, 422);
  assert.equal((await invalid.json()).error.details[0].field, 'tipoDocumento');
  assert.equal((await app.fetch(new Request(url))).status, 405);
  const schema = await (await app.fetch(new Request('http://localhost/openapi.json'))).json();
  const operation = schema.paths[new URL(url).pathname].post;
  assert.deepEqual(operation.security, []);
  assert.deepEqual(operation.requestBody.content['application/json'].schema.required, ['anoFatoGerador', 'tipoDocumento', 'natureza']);
  assert.ok(operation.responses['200'].content['application/json'].schema.properties.avisos);
  assert.equal(JSON.stringify(logs).includes('123.45'), false);
  assert.ok(logs.some(entry => entry.event === 'request.completed' && entry.status === 200));
});
