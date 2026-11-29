/**
 * Verifica a terceira fatia contra vetores e regras da base unificada NFS-e Java.
 * Cobre diagnósticos de negócio, limites estruturais e percentuais exatos.
 * @author Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceFactory } from '../src/application/service-factory.js';
import { FiscalDecimal } from '../src/domain/fiscal-decimal.js';
import { createApplication } from '../src/http/application.js';
import worker from '../src/adapters/worker.js';
import vercel from '../api/index.js';

const service = ServiceFactory.createBaseNfse();
const common = { anoFatoGerador: 2026, opSimpNac: 1, situacao: 'comum' };
const amounts = { vServ: '100', vDescIncond: '5', vISSQN: '5', vPIS: '5', vCOFINS: '5' };
const rental = { pCopropriedade: '10', vTotOper: '1000', vDescIncondTot: '5', somaAjustesLocImoveis: '5' };
const doc = (tpAjusteBC = '101', vAjusteAplic = '5', xTpAjusteBC) => ({ tpAjusteBC, vAjusteAplic, ...(xTpAjusteBC === undefined ? {} : { xTpAjusteBC }) });
const codes = result => result.erros.map(error => error.codigo);

test('RTC-014 NFS-e reproduz vetores comum, salão e locação do Java', () => {
  for (const situacao of ['comum', 'salaoParceiro']) {
    assert.deepEqual(service.calculate({ ...common, ...amounts, situacao }), { baseRG: '80.00', baseSN: null, avisos: [], erros: [] });
  }
  assert.equal(service.calculate({ ...common, situacao: 'locacao9903', locacao: rental, vPIS: '5', vCOFINS: '5' }).baseRG, '89.00');
  const optant = service.calculate({ ...common, ...amounts, opSimpNac: '3', regApIBSCBSSN: '3', situacao: 'salaoParceiro', documentos: [doc('102'), doc('9', '3')] });
  assert.equal(optant.baseRG, '75.00');
  assert.equal(optant.baseSN, '90.00');
  const rent = service.calculate({ ...common, opSimpNac: 3, regApIBSCBSSN: 2, situacao: 'locacao9903', locacao: { pCopropriedade: '50', vTotOper: '800', vDescIncondTot: '80', somaAjustesLocImoveis: '10' }, vPIS: '0.65', vCOFINS: '3' });
  assert.equal(rent.baseRG, '351.35'); assert.equal(rent.baseSN, '360.00');
  assert.deepEqual(codes(rent), ['EXXX-LOC-SN']);
});

test('RTC-014 NFS-e separa repercussão de ajustes por situação e regime', () => {
  for (const type of ['101', '102', '103', '104', '105', '199']) {
    const result = service.calculate({ ...common, opSimpNac: 3, regApIBSCBSSN: 1, vServ: '100', documentos: [doc(type, '10', 'Outro ajuste')] });
    assert.equal(result.baseRG, '90.00'); assert.equal(result.baseSN, '90.00');
  }
  for (const situacao of ['comum', 'salaoParceiro']) for (const regime of [1, 2, 3]) {
    const result = service.calculate({ ...common, ...amounts, situacao, opSimpNac: 3, regApIBSCBSSN: regime, documentos: [doc('9', '15')] });
    assert.equal(result.baseRG, '80.00');
    assert.equal(result.baseSN, situacao === 'salaoParceiro' && regime !== 3 ? '80.00' : '95.00');
  }
});

test('RTC-015 NFS-e preserva MEI, regimes obrigatórios/proibidos e pendência', () => {
  const mei = service.calculate({ ...common, opSimpNac: 2, regApIBSCBSSN: 1, documentos: [doc('999')] });
  assert.equal(mei.baseRG, null); assert.equal(mei.baseSN, null);
  assert.deepEqual(codes(mei), ['E0436']); assert.equal(mei.avisos.length, 2);
  assert.ok(service.calculate({ ...common, opSimpNac: 2 }).avisos[0].startsWith('E1302'));
  for (const opSimpNac of [3, 4]) {
    const result = service.calculate({ ...common, opSimpNac, vServ: '100' });
    assert.deepEqual(codes(result), ['EXXX-REGAP']); assert.equal(result.baseSN, null);
  }
  assert.deepEqual(codes(service.calculate({ ...common, regApIBSCBSSN: 1 })), ['EXXX-REGAP']);
  const pending = service.calculate({ ...common, opSimpNac: 4, regApIBSCBSSN: 1, vServ: '100', situacao: 'locacao9903', locacao: rental });
  assert.equal(pending.baseSN, '99.50'); assert.deepEqual(pending.erros, []); assert.ok(pending.avisos.some(message => message.includes('pendente')));
});

test('RTC-015 NFS-e diagnostica e filtra documentos antes de agregar', () => {
  const invalid = service.calculate({ ...common, vServ: '100', documentos: [doc('199', '90', '  '), doc('desconhecido', '90'), doc('101', '5')] });
  assert.equal(invalid.baseRG, '95.00'); assert.deepEqual(codes(invalid), ['LEIAUTE-XTP']); assert.equal(invalid.avisos.length, 1);
  assert.deepEqual(codes(service.calculate({ ...common, vServ: '5', documentos: [doc()] })), ['E1534']);
  const negative = service.calculate({ ...common, vServ: '5', vDescIncond: '1', opSimpNac: 3, regApIBSCBSSN: 1, documentos: [doc()] });
  assert.equal(negative.baseRG, '-1.00'); assert.deepEqual(codes(negative), ['E1534', 'BASE-NEGATIVA', 'BASE-NEGATIVA']);
  assert.deepEqual(codes(service.calculate({ ...common, vDescIncond: '0.005' })), []);
  assert.equal(service.calculate({ ...common, vDescIncond: '1.313' }).baseRG, '-1.31');
});

test('RTC-014 RTC-015 NFS-e deduções respeitam vigência e contexto defensivo', () => {
  for (const [year, expected] of [[2026, '80.00'], [2027, '90.00'], [2032, '90.00'], [2033, '95.00'], [2034, '95.00']]) assert.equal(service.calculate({ ...common, ...amounts, anoFatoGerador: year }).baseRG, expected);
  const ignored = service.calculate({ ...common, situacao: 'locacao9903', locacao: rental, documentos: [doc('199'), doc()] });
  assert.equal(ignored.baseRG, '99.00'); assert.deepEqual(codes(ignored), ['LEIAUTE-XTP']); assert.ok(ignored.avisos[0].includes('ignorados'));
  assert.ok(service.calculate({ ...common, locacao: rental }).avisos[0].includes('fora de contexto'));
  assert.deepEqual(codes(service.calculate({ ...common, opSimpNac: 2, situacao: 'locacao9903', locacao: rental, documentos: [doc()] })), ['EXXX-LOC-SN', 'E0436']);
  assert.equal(service.calculate({ ...common, vServ: null, documentos: null, locacao: null, regApIBSCBSSN: null }).baseRG, '0.00');
});

test('RTC-016 NFS-e mantém produto percentual exato até publicação HALF_EVEN', () => {
  for (const [total, expected] of [['10.05', '1.00'], ['10.15', '1.02'], ['0.050000000001', '0.01']]) {
    assert.equal(service.calculate({ ...common, situacao: 'locacao9903', locacao: { ...rental, vTotOper: total, vDescIncondTot: '0', somaAjustesLocImoveis: '0' } }).baseRG, expected);
  }
  assert.equal(service.calculate({ ...common, vServ: '-1.015' }).baseRG, '-1.02');
  assert.equal(service.calculate({ ...common, vServ: -1.005 }).baseRG, '-1.00');
  assert.equal(service.calculate({ ...common, vDescIncond: '-1.015' }).baseRG, '1.02');
  assert.equal(service.calculate({ ...common, situacao: 'locacao9903', locacao: { ...rental, pCopropriedade: '150' } }).baseRG, '1485.00');
  assert.equal(FiscalDecimal.publish(FiscalDecimal.multiply(FiscalDecimal.parse('800'), FiscalDecimal.parse('50')), 10n ** 24n), '400.00');
});

test('RTC-017 NFS-e rejeita estrutura, enums e grupos inválidos antes de calcular', () => {
  const invalidInputs = [null, [], {}, { ...common, anoFatoGerador: 0 }, { ...common, anoFatoGerador: 10000 }, { ...common, opSimpNac: 5 }, { ...common, opSimpNac: true }, { ...common, opSimpNac: '' }, { ...common, regApIBSCBSSN: 4 }, { ...common, situacao: 'COMUM' }, { ...common, desconhecido: '1' }, { ...common, documentos: {} }, { ...common, documentos: [null] }, { ...common, documentos: [doc('', '1')] }, { ...common, documentos: [doc('101', null)] }, { ...common, documentos: [doc('101', '-1')] }, { ...common, documentos: [doc('101', '1', 2)] }, { ...common, documentos: [{ ...doc(), extra: 1 }] }, { ...common, situacao: 'locacao9903' }, { ...common, locacao: {} }, { ...common, locacao: { ...rental, pCopropriedade: '-1' } }, { ...common, locacao: { ...rental, extra: 0 } }, { ...common, vServ: true }, { ...common, vServ: '-0.0000000000001' }];
  for (const input of invalidInputs) assert.throws(() => service.calculate(input), error => error.code === 'INVALID_INPUT' && error.status === 422);
});

test('RTC-017 NFS-e publica erros de negócio em 200, erros estruturais seguros e schema', async () => {
  const logs = [];
  const app = createApplication({ logger: entry => logs.push(entry) });
  const url = 'http://localhost/calculadora/base-calculo/base-calculo-unificada-nfse';
  const post = input => app.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }));
  const response = await post({ ...common, opSimpNac: 3, vServ: '123.45' });
  assert.equal(response.status, 200); assert.equal((await response.json()).erros[0].codigo, 'EXXX-REGAP');
  const invalid = await post({ ...common, situacao: 'locacao9903' });
  assert.equal(invalid.status, 422); assert.equal((await invalid.json()).error.details[0].field, 'locacao');
  assert.equal((await app.fetch(new Request(url))).status, 405);
  const operation = (await (await app.fetch(new Request('http://localhost/openapi.json'))).json()).paths[new URL(url).pathname].post;
  assert.deepEqual(operation.security, []); assert.ok(operation.responses['200'].content['application/json'].schema.properties.erros);
  assert.ok(logs.some(entry => entry.event === 'calculation.business-errors'));
  assert.equal(JSON.stringify(logs).includes('123.45'), false);
  for (const adapter of [worker, vercel]) {
    const result = await adapter.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...common, ...amounts }) }), {});
    assert.equal((await result.json()).baseRG, '80.00');
  }
});
