/**
 * Verifica a geração XML dos sete documentos contra os XMLs de referência do Java.
 * Cobre ordem JAXB, atributos, formatação numérica, limites seguros e o contrato HTTP.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';

const fixture = nome => readFileSync(new URL(`./fixtures/java-xml/${nome}`, import.meta.url), 'utf8');
const ENTRADA = JSON.parse(fixture('entrada.json'));
const TIPOS = ['nfe', 'nfce', 'cte', 'cte-simplificado', 'bpe', 'bpe-tm', 'nf3e'];
const servico = () => ServiceFactory.createXmlGeracao();
const roc = (IBSCBS = { CST: '000', cClassTrib: '000001' }) => ({ objetos: [{ nObj: 1, tribCalc: { IBSCBS } }] });
const post = (body, suffix = '?tipo=bpe', headers = { 'content-type': 'application/json' }) => new Request(`http://localhost/calculadora/xml/generate${suffix}`, { method: 'POST', headers, body: JSON.stringify(body) });

test('RTC-051 geração: sete documentos idênticos aos XMLs de referência do Java (entradas/xml)', () => {
  assert.deepEqual(servico().tipos(), TIPOS);
  const antes = JSON.stringify(ENTRADA);
  for (const tipo of TIPOS) {
    const { tipo: canonico, xml } = servico().gerar(ENTRADA, tipo);
    assert.equal(canonico, tipo);
    assert.equal(xml, fixture(`${tipo}.xml`).replace(/\r\n/g, '\n').trimEnd(), `XML divergente: ${tipo}`);
  }
  assert.equal(JSON.stringify(ENTRADA), antes);
  assert.ok(!servico().gerar(ENTRADA, 'nfe').xml.includes('memoriaCalculo'));
});

test('RTC-051 geração: ROC numérico do Node gera o mesmo XML que o ROC textual do Java', () => {
  const numerico = JSON.parse(JSON.stringify(ENTRADA), (chave, valor) => typeof valor === 'string' && /^\d+\.\d+$/.test(valor) && chave !== 'pRedutor' ? Number(valor) : valor);
  numerico.objetos[0].tribCalc.IS.qTrib = 1;
  for (const tipo of TIPOS) assert.equal(servico().gerar(numerico, tipo).xml, servico().gerar(ENTRADA, tipo).xml, tipo);
  const formatos = { objetos: [{ nObj: 7, tribCalc: { IS: { CSTIS: '000', cClassTribIS: '000001', vBCIS: 1.005, pIS: 14.12345, qTrib: 2.5 }, IBSCBS: { CST: '000', cClassTrib: '000001', gIBSCBS: { vBC: 100, gCBS: { pCBS: 0.9, vCBS: 0.9 } } } } }], total: { tribCalc: {} } };
  const xml = servico().gerar(formatos, 'NFE').xml;
  assert.ok(xml.includes('<det nItem="7">'));
  assert.ok(xml.includes('<vBCIS>1.00</vBCIS>') && xml.includes('<pIS>14.1234</pIS>') && xml.includes('<qTrib>2.5000</qTrib>'));
  assert.ok(xml.includes('<vBC>100.00</vBC>') && xml.includes('<pCBS>0.90</pCBS>'));
  assert.ok(xml.includes('  <total/>'));
});

test('RTC-051 geração: cardinalidade, total, nObj, enum, competência e compra governamental como os serviços Java', () => {
  const dois = { objetos: [roc().objetos[0], { ...roc().objetos[0], nObj: 2 }], total: { tribCalc: {} } };
  for (const tipo of ['cte', 'cte-simplificado', 'bpe', 'bpe-tm']) assert.throws(() => servico().gerar(dois, tipo), { code: 'INVALID_ROC' });
  const nf3e = servico().gerar(dois, 'nf3e').xml;
  assert.equal((nf3e.match(/<NFdet>/g) ?? []).length, 1);
  assert.ok(nf3e.includes('<det nItem="1">') && nf3e.includes('<det nItem="2">'));
  for (const tipo of ['nfe', 'nfce', 'bpe-tm', 'nf3e']) assert.throws(() => servico().gerar(roc(), tipo), { code: 'INVALID_ROC', details: [{ field: 'total.tribCalc' }] });
  assert.throws(() => servico().gerar({ objetos: [{ tribCalc: roc().objetos[0].tribCalc }], total: { tribCalc: {} } }, 'nfe'), { details: [{ field: 'objetos.0.nObj' }] });
  assert.ok(servico().gerar({ ...roc({ CST: '000', cClassTrib: '000001', indDoacao: 1 }), total: { tribCalc: {} } }, 'nf3e').xml.includes('<indDoacao>1</indDoacao>'));
  assert.throws(() => servico().gerar({ ...roc({ CST: '000', cClassTrib: '000001', indDoacao: 2 }), total: { tribCalc: {} } }, 'nf3e'), { code: 'INVALID_ROC' });
  const competencia = valor => ({ objetos: [{ nObj: 1, tribCalc: { IBSCBS: { CST: '000', cClassTrib: '000001', gAjusteCompet: { competApur: valor, vIBS: '1.00', vCBS: '2.00' } } } }], total: { tribCalc: {} } });
  assert.ok(servico().gerar(competencia('2026-01'), 'nfe').xml.includes('<competApur>2026-01</competApur>'));
  for (const valor of ['2026-13', '2026-1', '202601']) assert.throws(() => servico().gerar(competencia(valor), 'nfe'), { code: 'INVALID_ROC' });
  const compra = pRedutor => servico().gerar({ ...roc(), oper: { gCompraGov: { tpEnteGov: 6, pRedutor, tpOperGov: 5 } } }, 'cte').xml;
  for (const [entrada, saida] of [['60', '60.00'], ['1.23455', '1.2346'], ['0.20805', '0.208'], [0, '0.00']]) assert.ok(compra(entrada).includes(`<pRedutor>${saida}</pRedutor>`), entrada);
  for (const pRedutor of ['x', '-1', '101', '9'.repeat(500), {}]) assert.throws(() => compra(pRedutor), { code: 'INVALID_ROC' });
  for (const campo of ['tpEnteGov', 'tpOperGov']) for (const valor of [0, 7, '1', 1.5]) {
    assert.throws(() => servico().gerar({ ...roc(), oper: { gCompraGov: { [campo]: valor } } }, 'bpe'), { code: 'INVALID_ROC' });
  }
  assert.ok(!servico().gerar(roc(), 'cte').xml.includes('<ide>'));
});

test('RTC-051 geração: escapa texto e atributo, omite nulos e rejeita entradas malformadas sem ecoar valores', () => {
  const xml = servico().gerar({ objetos: [{ nObj: '"<&>', tribCalc: { IBSCBS: { CST: '<&>"\'😀', cClassTrib: '', indDoacao: null } } }], total: { tribCalc: {} } }, 'nfe').xml;
  assert.ok(xml.includes('<det nItem="&quot;&lt;&amp;&gt;">') && xml.includes('<CST>&lt;&amp;&gt;"\'😀</CST>') && xml.includes('<cClassTrib></cClassTrib>'));
  assert.ok(!xml.includes('indDoacao'));
  for (const valor of ['\u0000', '\ud800', 'x'.repeat(129), {}, [], true, NaN, 1e21, 1e-7]) {
    assert.throws(() => servico().gerar(roc({ CST: valor, cClassTrib: '000001' }), 'bpe'), { code: 'INVALID_ROC' });
  }
  for (const nObj of [{}, 'x'.repeat(129), '\u0000']) assert.throws(() => servico().gerar({ objetos: [{ nObj, tribCalc: roc().objetos[0].tribCalc }], total: { tribCalc: {} } }, 'nfe'), { code: 'INVALID_ROC' });
  for (const input of [null, [], {}, { objetos: [] }, { objetos: [null] }, roc({ CST: '000' }), roc({ CST: '000', cClassTrib: '000001', gIBSCBS: [] }), { ...roc(), oper: { gCompraGov: [] } }]) {
    assert.throws(() => servico().gerar(input, 'bpe'), { code: 'INVALID_ROC' });
  }
  assert.throws(() => servico().gerar({ objetos: roc().objetos, total: { tribCalc: { IBSCBSTot: { gIBS: [] } } } }, 'nfe'), { code: 'INVALID_ROC' });
  assert.throws(() => servico().gerar({ objetos: [{ nObj: 1, tribCalc: { IBSCBS: { CST: '000', cClassTrib: '1', gIBSCBS: { gIBSUF: 'x' } } } }] }, 'bpe'), { code: 'INVALID_ROC' });
  for (const tipo of [undefined, '', 'nfse', 'xml', '__proto__', 'constructor', 1]) assert.throws(() => servico().gerar(roc(), tipo), { code: 'XML_TYPE_NOT_SUPPORTED' });
  assert.equal(servico().gerar(roc(), ' BPE ').tipo, 'bpe');
});

test('RTC-051 geração HTTP: JSON ou XML bruto, transporte seguro, logs sem conteúdo e OpenAPI', async () => {
  const logs = [];
  const app = createApplication({ logger: event => logs.push(event) });
  const resposta = await app.fetch(post(ENTRADA, '?tipo=nfe'));
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.equal(corpo.tipo, 'nfe');
  assert.equal(corpo.xml, fixture('nfe.xml').replace(/\r\n/g, '\n').trimEnd());
  assert.match(corpo.nest_step, /validate\?tipo=nfe&subtipo=grupo/);
  assert.equal(resposta.headers.get('cache-control'), 'no-store');
  const bruto = await app.fetch(post(ENTRADA, '?tipo=cte', { 'content-type': 'application/json', accept: 'application/xml' }));
  assert.equal(bruto.status, 200);
  assert.match(bruto.headers.get('content-type'), /^application\/xml/);
  assert.match(decodeURIComponent(bruto.headers.get('x-nest-step')), /subtipo=grupo/);
  assert.equal(await bruto.text(), fixture('cte.xml').replace(/\r\n/g, '\n').trimEnd());
  assert.ok(logs.some(e => e.event === 'xml.generated' && e.tipo === 'nfe' && e.formato === 'json'));
  assert.ok(logs.some(e => e.event === 'xml.generated' && e.tipo === 'cte' && e.formato === 'xml'));
  assert.ok(!JSON.stringify(logs).includes('550001'));
  for (const [request, status, code] of [
    [post(roc(), ''), 422, 'XML_TYPE_NOT_SUPPORTED'],
    [post(roc(), '?tipo=nfse'), 422, 'XML_TYPE_NOT_SUPPORTED'],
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
  assert.equal((await (await app.fetch(new Request('http://localhost/calculadora/xml/generate'))).json()).tipos.length, 7);
  assert.equal((await app.fetch(new Request('http://localhost/calculadora/xml/generate', { method: 'HEAD' }))).status, 200);
  const operacao = (await (await app.fetch(new Request('http://localhost/openapi.json'))).json()).paths['/calculadora/xml/generate'].post;
  assert.deepEqual(operacao.security, []);
  assert.equal(operacao['x-human-usable'], true);
  assert.deepEqual(operacao.parameters[0].schema.enum, TIPOS);
  assert.ok(operacao.responses['200'].content['application/xml']);
});

test('RTC-051 geração: ROC produzido pelo regime-geral do Node serializa sem ajustes', () => {
  const resultado = ServiceFactory.createCalculoTributos().calcularRegimeGeral({ id: '1', versao: '1', dhFatoGerador: '2026-06-01T10:00:00', municipio: 4314902, uf: 'RS', tpDoc: 55, itens: [{ numero: 1, ncm: '24021000', cst: '000', cClassTrib: '000001', baseCalculo: '100.00', quantidade: '10', unidade: 'VN' }] });
  const xml = servico().gerar(resultado, 'nfe').xml;
  assert.ok(xml.includes('<vBC>100.00</vBC>') && xml.includes('<pCBS>0.90</pCBS>') && xml.includes('<vCBS>0.90</vCBS>') && xml.includes('<vBCIBSCBS>100.00</vBCIBSCBS>'));
  assert.ok(!xml.includes('memoriaCalculo') && !xml.includes('calculoSimulado'));
});
