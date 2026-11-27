/**
 * Verifica fórmulas, vigências e o contrato HTTP da primeira fatia RTC.
 * Reutiliza vetores Java e cobre rejeições sem chamadas fiscais externas.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';

const service = ServiceFactory.createBaseCalculo();

test('RTC-001 CBS/IBS soma e subtrai todos os componentes do Java', () => {
  const input = Object.fromEntries(service.describe('cbs-ibs-mercadorias').campos.map(campo => [campo, '5']));
  assert.equal(service.calculate('cbs-ibs-mercadorias', { ...input, anoFatoGerador: 2026, valorBem: '105' }).baseCalculo, '100.00');
});

test('RTC-001 IS soma e subtrai todos os componentes do Java', () => {
  const input = Object.fromEntries(service.describe('is-mercadorias').campos.map(campo => [campo, '5']));
  assert.equal(service.calculate('is-mercadorias', { ...input, anoFatoGerador: 2027, valorBem: '105' }).baseCalculo, '105.00');
});

test('RTC-002 mantém precisão decimal, sem arredondar componentes', () => {
  assert.equal(service.calculate('cbs-ibs-mercadorias', { anoFatoGerador: 2026, valorBem: '0.1001', juros: '0.2002' }).baseCalculo, '0.3003');
  assert.equal(service.calculate('is-mercadorias', { anoFatoGerador: 2027 }).baseCalculo, '0.00');
});

test('RTC-002 RTC-003 verifica limites de precisão e ano', () => {
  assert.equal(service.calculate('cbs-ibs-mercadorias', { anoFatoGerador: 9999, valorBem: '999999999999999999.999999999999' }).baseCalculo, '999999999999999999.999999999999');
  assert.equal(service.calculate('cbs-ibs-mercadorias', { anoFatoGerador: 2026, valorBem: 0.1, juros: 0.2 }).baseCalculo, '0.30');
  for (const value of [9007199254740992, '0.1234567890123', '1000000000000000000', NaN, Infinity]) {
    assert.throws(() => service.calculate('cbs-ibs-mercadorias', { anoFatoGerador: 2026, valorBem: value }));
  }
  for (const year of [2026.5, 10000, '2026']) assert.throws(() => service.calculate('cbs-ibs-mercadorias', { anoFatoGerador: year }));
  assert.throws(() => service.describe('inexistente'), error => error.code === 'NOT_FOUND');
});

test('RTC-003 valida início e extinção dos tributos nas fronteiras', () => {
  for (const [kind, year] of [['cbs-ibs-mercadorias', 2026], ['is-mercadorias', 2027]]) {
    assert.throws(() => service.calculate(kind, { anoFatoGerador: year - 1 }), /ano/);
    assert.doesNotThrow(() => service.calculate(kind, { anoFatoGerador: year }));
    assert.doesNotThrow(() => service.calculate(kind, { anoFatoGerador: 2032, valorBem: '10', icms: '1' }));
    assert.throws(() => service.calculate(kind, { anoFatoGerador: 2033, icms: '1' }), /2033/);
  }
  for (const field of ['pis', 'pisImportacao', 'cofins', 'cofinsImportacao']) {
    assert.throws(() => service.calculate('cbs-ibs-mercadorias', { anoFatoGerador: 2027, [field]: '1' }), /2027/);
  }
});

test('RTC-003 rejeita campos desconhecidos, negativos, nulos e base negativa', () => {
  for (const input of [null, [], {}, { anoFatoGerador: 2026, valorBem: null }, { anoFatoGerador: 2026, valorBem: '-1' }, { anoFatoGerador: 2026, valorBem: '1e3' }, { anoFatoGerador: 2026, valorBem: true }, { anoFatoGerador: 2026, descontoIncondicional: '1' }, { anoFatoGerador: 2026, xyz: '1' }]) {
    assert.throws(() => service.calculate('cbs-ibs-mercadorias', input));
  }
});

test('RTC-001 reproduz vetores dos testes de integração Java', () => {
  const cases = [
    ['cbs-ibs-mercadorias', { anoFatoGerador: 2027, valorBem: '1000', ajusteAcrescimos: '50', juros: '20', multas: '10', encargos: '30', frete: '40', impostoSeletivo: '100', outrosTributos: '25', demaisImportancias: '15' }, '1290.00'],
    ['cbs-ibs-mercadorias', { anoFatoGerador: 2026, valorBem: '1000', icms: '100', iss: '50', pis: '16.50', pisImportacao: '10', cofins: '76', cofinsImportacao: '20', cosip: '5', ipi: '150', descontoIncondicional: '50' }, '522.50'],
    ['is-mercadorias', { anoFatoGerador: 2027, valorBem: '2000', icms: '100', iss: '50', cosip: '5', ipi: '150', descontoIncondicional: '50', bonificacao: '100', devolucaoVendas: '200' }, '1345.00'],
    ['is-mercadorias', { anoFatoGerador: 2027, valorBem: '1000', ajusteAcrescimos: '50', juros: '20', multas: '10', encargos: '30', freteCobrado: '40', outrosTributos: '25', demaisImportancias: '15' }, '1190.00'],
  ];
  for (const [kind, input, expected] of cases) assert.equal(service.calculate(kind, input).baseCalculo, expected);
});

const logs = [];
const app = createApplication({ logger: entry => logs.push(entry) });
const path = '/calculadora/base-calculo/cbs-ibs-mercadorias';
const request = (body, headers = { 'content-type': 'application/json' }) => new Request(`http://localhost${path}`, { method: 'POST', headers, body });

test('RTC-004 HTTP retorna contrato seguro e orientação', async () => {
  const response = await app.fetch(request(JSON.stringify({ anoFatoGerador: 2026, valorBem: '105', frete: '5' })));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).baseCalculo, '110.00');
  assert.ok(response.headers.get('x-request-id'));
  const error = await app.fetch(request('{'));
  assert.equal(error.status, 400);
  const body = await error.json();
  assert.ok(body.error.code && body.error.message && body.error.details && body.nest_step);
  assert.equal(JSON.stringify(body).includes('SyntaxError'), false);
  assert.equal(logs.some(entry => entry.event === 'request.completed'), true);
});

test('RTC-004 rejeita media type, método, rota e corpo acima do limite', async () => {
  assert.equal((await app.fetch(request('{}', { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await app.fetch(new Request(`http://localhost${path}`))).status, 405);
  assert.equal((await app.fetch(new Request('http://localhost/calculadora/inexistente'))).status, 404);
  assert.equal((await app.fetch(request(' '.repeat(65537)))).status, 413);
});

test('RTC-005 OpenAPI descreve os dois contratos e acesso público', async () => {
  const response = await app.fetch(new Request('http://localhost/openapi.json'));
  const schema = await response.json();
  assert.ok(schema.paths[path].post.requestBody);
  assert.deepEqual(schema.paths[path].post.security, []);
});
