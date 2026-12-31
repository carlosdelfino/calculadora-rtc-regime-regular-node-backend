/**
 * Verifica o port do serializador tributário BPe e o contrato HTTP público.
 * Cobre a ordem JAXB, grupos opcionais e limites seguros sem depender de rede.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';

const roc = (IBSCBS = { CST: '000', cClassTrib: '000001' }) => ({ objetos: [{ nObj: 1, tribCalc: { IBSCBS } }] });
const servico = () => ServiceFactory.createXmlBpe();
const post = (body, suffix = '?tipo=bpe', headers = { 'content-type': 'application/json' }) => new Request(`http://localhost/calculadora/xml/generate${suffix}`, { method: 'POST', headers, body: JSON.stringify(body) });

test('RTC-049 BPe: ordem e estrutura do fragmento mínimo equivalem às classes JAXB', () => {
  const input = roc();
  assert.equal(servico().gerar(input, 'bpe'), '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><infBPe xmlns="http://www.portalfiscal.inf.br/bpe"><imp><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></IBSCBS></imp></infBPe>');
  assert.deepEqual(input, roc());
});

test('RTC-049 BPe: serializa todos os grupos opcionais na ordem Java e preserva zeros/precisão', () => {
  const grupo = (p, v) => ({ [v]: '0.00', gRed: { pAliqEfet: '0.2080', pRedAliq: '60.00' }, gDevTrib: { vDevTrib: '0.00' }, gDif: { vDif: '1.00', pDif: '10.00' }, [p]: '0.9000' });
  const input = roc({
    gEstornoCred: { vCBSEstCred: '0.00', vIBSEstCred: '0.00' },
    gIBSCBS: {
      gTribCompraGov: { pAliqIBSUF: '0.10', vTribIBSUF: '1.00', pAliqIBSMun: '0.00', vTribIBSMun: '0.00', pAliqCBS: '0.90', vTribCBS: '9.00' },
      gTribRegular: { CSTReg: '000', cClassTribReg: '000001', pAliqEfetRegIBSUF: '0.10', vTribRegIBSUF: '1.00', pAliqEfetRegIBSMun: '0.00', vTribRegIBSMun: '0.00', pAliqEfetRegCBS: '0.90', vTribRegCBS: '9.00' },
      gCBS: grupo('pCBS', 'vCBS'), vIBS: '0.00', gIBSMun: grupo('pIBSMun', 'vIBSMun'), gIBSUF: grupo('pIBSUF', 'vIBSUF'), vBC: '1000000000000.01',
    }, indDoacao: 1, cClassTrib: '000001', CST: '000', ignorado: '<nao />',
  });
  input.oper = { gCompraGov: { tpOperGov: 1, pRedutor: '0.20805', tpEnteGov: 2 } };
  const antes = JSON.stringify(input);
  const xml = servico().gerar(input, 'bpe');
  assert.ok(xml.includes('<ide><gCompraGov><tpEnteGov>2</tpEnteGov><pRedutor>0.208</pRedutor><tpOperGov>1</tpOperGov></gCompraGov></ide><imp>'));
  assert.ok(xml.includes('<CST>000</CST><cClassTrib>000001</cClassTrib><indDoacao>1</indDoacao><gIBSCBS><vBC>1000000000000.01</vBC><gIBSUF>'));
  assert.ok(xml.includes('<pCBS>0.9000</pCBS><gDif><pDif>10.00</pDif><vDif>1.00</vDif></gDif><gDevTrib><vDevTrib>0.00</vDevTrib></gDevTrib><gRed><pRedAliq>60.00</pRedAliq><pAliqEfet>0.2080</pAliqEfet></gRed><vCBS>0.00</vCBS>'));
  assert.ok(xml.indexOf('<gTribRegular>') < xml.indexOf('<gTribCompraGov>'));
  assert.ok(xml.includes('<gEstornoCred><vIBSEstCred>0.00</vIBSEstCred><vCBSEstCred>0.00</vCBSEstCred></gEstornoCred>'));
  assert.ok(!xml.includes('ignorado'));
  assert.equal(JSON.stringify(input), antes);
  for (const [percentual, esperado] of [['60', '60.00'], ['1.23455', '1.2346'], ['0', '0.00']]) {
    input.oper.gCompraGov.pRedutor = percentual;
    assert.ok(servico().gerar(input, 'bpe').includes(`<pRedutor>${esperado}</pRedutor>`));
  }
});

test('RTC-049 BPe: escapa texto, omite nulos e rejeita tipos e caracteres ilegais sem ecoar entrada', () => {
  const xml = servico().gerar(roc({ CST: '<&>"\'😀', cClassTrib: '', indDoacao: null }), 'bpe');
  assert.ok(xml.includes('&lt;&amp;&gt;&quot;&apos;😀'));
  assert.ok(!xml.includes('indDoacao'));
  for (const valor of ['\u0000', '\ud800', 'x'.repeat(129), {}, [], true, NaN]) {
    assert.throws(() => servico().gerar(roc({ CST: valor, cClassTrib: '000001' }), 'bpe'), { code: 'INVALID_ROC' });
  }
  for (const input of [null, [], {}, { objetos: [] }, { objetos: [{}, {}] }, { objetos: [null] }, roc({ CST: '000' }), roc({ CST: '000', cClassTrib: '000001', gIBSCBS: [] }), { ...roc(), oper: { gCompraGov: [] } }]) {
    assert.throws(() => servico().gerar(input, 'bpe'), { code: 'INVALID_ROC' });
  }
  for (const pRedutor of ['x', '-1', '101', '9'.repeat(500), {}, { toString: null }]) {
    assert.throws(() => servico().gerar({ ...roc(), oper: { gCompraGov: { pRedutor } } }, 'bpe'), { code: 'INVALID_ROC' });
  }
  for (const campo of ['tpEnteGov', 'tpOperGov']) for (const valor of [0, 7, '1', {}, 1.5]) {
    assert.throws(() => servico().gerar({ ...roc(), oper: { gCompraGov: { [campo]: valor } } }, 'bpe'), { code: 'INVALID_ROC' });
  }
  assert.ok(servico().gerar({ ...roc(), oper: { gCompraGov: { tpEnteGov: 6, tpOperGov: 5 } } }, 'bpe').includes('<tpOperGov>5</tpOperGov>'));
  for (const tipo of [undefined, '', 'nfe', 'BPE']) assert.throws(() => servico().gerar(roc(), tipo), { code: 'XML_TYPE_NOT_SUPPORTED' });
});

test('RTC-049 BPe HTTP: envelope seguro, transporte, método e catálogos preservados', async () => {
  const logs = [];
  const app = createApplication({ logger: event => logs.push(event) });
  const resposta = await app.fetch(post(roc()));
  assert.equal(resposta.status, 200);
  const resultado = await resposta.json();
  assert.equal(resultado.tipo, 'bpe');
  assert.match(resultado.xml, /<infBPe xmlns=/);
  assert.ok(resultado.nest_step);
  assert.equal(resposta.headers.get('cache-control'), 'no-store');
  assert.ok(logs.some(e => e.event === 'xml.generated' && e.tipo === 'bpe'));
  assert.ok(!JSON.stringify(logs).includes('000001'));
  for (const [request, status, code] of [
    [post(roc(), ''), 422, 'XML_TYPE_NOT_SUPPORTED'],
    [post(roc(), '?tipo=nfe'), 422, 'XML_TYPE_NOT_SUPPORTED'],
    [post({ objetos: [] }), 422, 'INVALID_ROC'],
    [post(roc(), '?tipo=bpe', { 'content-type': 'text/xml' }), 415, 'UNSUPPORTED_MEDIA_TYPE'],
    [new Request('http://localhost/calculadora/xml/generate?tipo=bpe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }), 400, 'INVALID_JSON'],
    [post({ extra: 'x'.repeat(66000) }), 413, 'PAYLOAD_TOO_LARGE'],
  ]) {
    const res = await app.fetch(request);
    assert.equal(res.status, status);
    const erro = await res.json();
    assert.equal(erro.error.code, code);
    assert.ok(erro.nest_step);
    assert.equal(erro.stack, undefined);
  }
  const put = await app.fetch(new Request('http://localhost/calculadora/xml/generate', { method: 'PUT' }));
  assert.equal(put.status, 405);
  assert.equal(put.headers.get('allow'), 'GET, HEAD, POST');
  const tipos = await (await app.fetch(new Request('http://localhost/calculadora/xml/generate'))).json();
  assert.equal(tipos.tipos.length, 7);
  assert.equal((await app.fetch(new Request('http://localhost/calculadora/xml/generate', { method: 'HEAD' }))).status, 200);
  assert.equal((await app.fetch(new Request('http://localhost/calculadora/xml/validate', { method: 'POST' }))).status, 405);
  const contrato = await (await app.fetch(new Request('http://localhost/openapi.json'))).json();
  const operacao = contrato.paths['/calculadora/xml/generate'].post;
  assert.deepEqual(operacao.security, []);
  assert.equal(operacao['x-human-usable'], true);
  assert.ok(operacao.requestBody.content['application/json']);
  assert.ok(operacao.responses['200'].content['application/json'].schema.properties.nest_step);
});
