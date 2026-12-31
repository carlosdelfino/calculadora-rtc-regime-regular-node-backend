/**
 * Verifica a validação XSD dos oito documentos contra os vetores do projeto Java.
 * Cobre parser seguro, tradução de padrões, regras cvc-* por mutação e o contrato HTTP.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';
import { analisarXml } from '../src/domain/xml/parser-xml.js';
import { traduzirPadraoXsd } from '../src/domain/xml/regex-xsd.js';
import { ValidadorXsd } from '../src/domain/xml/validador-xsd.js';

const BASE = new URL('./fixtures/java-xml/', import.meta.url);
const ler = caminho => readFileSync(new URL(caminho, BASE), 'utf8');
const TIPOS = ['nfe', 'nfce', 'nfse', 'cte', 'cte-simplificado', 'bpe', 'bpe-tm', 'nf3e'];
const servico = ServiceFactory.createXmlValidacao();
const GRUPO_NFE = ler('nfe.xml');
const NOTA_NFE = ler('valido/nfe/nota/nfe_valido.xml');
const rejeita = async (xml, regra, tipo = 'nfe', subtipo = 'grupo') => {
  await assert.rejects(() => servico.validar(xml, tipo, subtipo), error => {
    assert.equal(error.status, 422);
    assert.equal(error.code, 'XML_INVALIDO');
    assert.equal(error.details[0].regra, regra);
    assert.match(error.message, /^Erro na validação do XML: Erro na linha \d+, coluna \d+: /);
    return true;
  }, regra);
};

test('RTC-053 validação: XMLs válidos do Java (grupo e nota) e os sete gerados pelo Node passam nos XSD', async () => {
  assert.deepEqual(servico.tipos(), TIPOS);
  for (const tipo of TIPOS) for (const subtipo of ['grupo', 'nota']) {
    for (const arquivo of readdirSync(new URL(`valido/${tipo}/${subtipo}/`, BASE))) {
      assert.deepEqual(await servico.validar(ler(`valido/${tipo}/${subtipo}/${arquivo}`), tipo, subtipo), { valido: true, tipo, subtipo }, `${tipo}/${subtipo}/${arquivo}`);
    }
  }
  const roc = JSON.parse(ler('entrada.json'));
  const geracao = ServiceFactory.createXmlGeracao();
  for (const tipo of geracao.tipos()) assert.equal((await servico.validar(geracao.gerar(roc, tipo).xml, tipo, 'grupo')).valido, true, tipo);
  assert.equal((await servico.validar(GRUPO_NFE, ' NFE ', 'GRUPO')).tipo, 'nfe');
});

test('RTC-053 validação: mutações violam facetas, ordem, cardinalidade, atributos e raiz com regra e posição', async () => {
  await rejeita(GRUPO_NFE.replace('<vBC>249.30</vBC>', '<vBC>249.3</vBC>'), 'cvc-pattern-valid');
  await rejeita(GRUPO_NFE.replace('<tpEnteGov>2</tpEnteGov>', '<tpEnteGov>9</tpEnteGov>'), 'cvc-enumeration-valid');
  await rejeita(GRUPO_NFE.replace(/<CST>550<\/CST>\s*<cClassTrib>550001<\/cClassTrib>/, '<cClassTrib>550001</cClassTrib><CST>550</CST>'), 'cvc-complex-type.2.4.a');
  await rejeita(GRUPO_NFE.replace(/<total>[\s\S]*<\/total>/, ''), 'cvc-complex-type.2.4.b');
  await rejeita(GRUPO_NFE.replace('<CST>550</CST>', '<CST>550</CST><extra>1</extra>'), 'cvc-complex-type.2.4.a');
  await rejeita(GRUPO_NFE.replace('<det nItem="1">', '<det nItem="1" foo="x">'), 'cvc-complex-type.3.2.2');
  await rejeita(GRUPO_NFE.replace('<det nItem="1">', '<det>'), 'cvc-complex-type.4');
  await rejeita(GRUPO_NFE.replace('<imposto>', '<imposto>texto'), 'cvc-complex-type.2.3');
  await rejeita(GRUPO_NFE.replace('<CST>550</CST>', '<CST>5<b/>50</CST>'), 'cvc-type.3.1.2');
  await rejeita(GRUPO_NFE.replace(/infNFe/g, 'infNFX'), 'cvc-elt.1.a');
  await rejeita(GRUPO_NFE, 'cvc-elt.1.a', 'nfe', 'nota');
  await rejeita(GRUPO_NFE.replace('<infNFe ', '<infNFe xsi:type="x" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '), 'cvc-elt.4');
  const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(GRUPO_NFE)[0];
  await rejeita(GRUPO_NFE.replace(det, Array.from({ length: 991 }, (_, k) => det.replace('nItem="1"', `nItem="${k + 1}"`)).join('')), 'cvc-complex-type.2.4.a');
  assert.equal((await servico.validar(GRUPO_NFE.replace(det, `${det}${det.replace('nItem="1"', 'nItem="2"')}`), 'nfe', 'grupo')).valido, true);
  await rejeita(NOTA_NFE.replace(/Id="NFe\d+"/, 'Id="NFe123"'), 'cvc-pattern-valid', 'nfe', 'nota');
  const itens = /<det nItem="1">[\s\S]*?<\/det>/.exec(NOTA_NFE)[0];
  await rejeita(NOTA_NFE.replace(itens, `${itens}${itens}`), 'cvc-identity-constraint.4.1', 'nfe', 'nota');
  await rejeita(ler('valido/nfse/grupo/nfse_valido.xml'), 'cvc-elt.1.a', 'nfe', 'grupo');
});

test('RTC-053 validação: tipos primitivos, ID, any, simpleContent e minInclusive do validador interno', () => {
  const XS = '{http://www.w3.org/2001/XMLSchema}';
  const catalogo = {
    raizes: { grupo: [['urn:t', 'r', '#r']], nota: [] },
    elementos: { '{urn:o}x': ['urn:o', 'x', `${XS}integer`] },
    tipos: {
      '#r': { k: 'c', m: 0, at: [['id', `${XS}ID`, 0, null], ['alg', `${XS}anyURI`, 0, 'urn:fixo']], p: ['s', 1, 1, [
        ['c', 0, 1, [['e', 1, 1, 'urn:t', 'a', `${XS}date`], ['e', 1, 1, 'urn:t', 'b', `${XS}gYearMonth`]]],
        ['e', 0, 1, 'urn:t', 'c', `${XS}base64Binary`], ['e', 0, 1, 'urn:t', 'd', '#d'], ['e', 0, 1, 'urn:t', 'e', '#e'],
        ['e', 0, -1, 'urn:t', 'f', '#f'], ['a', 0, -1, '##other', 'lax', 'urn:t'], ['e', 0, 1, 'urn:t', 's', '#s'],
        ['e', 0, 1, 'urn:t', 'v', '#v'], ['a', 0, 1, 'urn:k', 'strict', 'urn:t'], ['a', 0, 1, '##local', 'skip', 'urn:t'],
      ]] },
      '#d': { k: 's', b: `${XS}gYearMonth`, ws: 'collapse', f: [{ minInclusive: '2026-01' }] },
      '#e': { k: 's', b: `${XS}integer`, ws: 'collapse', f: [{ minInclusive: '10' }] },
      '#f': { k: 'c', m: 0, at: [['n', `${XS}string`, 0, null]], p: null },
      '#s': { k: 'c', m: 0, at: [['n', `${XS}string`, 1, null]], sc: `${XS}base64Binary`, p: null },
      '#v': { k: 's', b: `${XS}string`, ws: 'replace', f: [{ length: 3 }] },
    },
  };
  const v = new ValidadorXsd(catalogo);
  const doc = corpo => analisarXml(`<r xmlns="urn:t" xmlns:o="urn:o" xmlns:k="urn:k"${corpo}</r>`);
  assert.equal(v.validar(doc(' id="a1" alg="urn:fixo"><a>2026-01-31</a><c>AAAA</c><d>2026-02</d><e>10</e><f n="1"/><o:x>5</o:x><k:n><k:m><o:x>6</o:x></k:m></k:n><s n="1">AAA=</s><v>a\tb</v><y xmlns=""><livre/></y>'), 'grupo'), true);
  for (const [corpo, regra] of [
    ['><a>2026-13-01</a>', 'cvc-datatype-valid.1.2.1'], ['><b>2026-1</b>', 'cvc-datatype-valid.1.2.1'],
    ['><c>A</c>', 'cvc-datatype-valid.1.2.1'], ['><d>2025-12</d>', 'cvc-minInclusive-valid'], ['><e>9</e>', 'cvc-minInclusive-valid'],
    [' alg="outro">', 'cvc-attribute.4'], [' id="1a">', 'cvc-datatype-valid.1.2.1'], ['><f n="1">x</f>', 'cvc-complex-type.2.3'],
    ['><f><g/></f>', 'cvc-complex-type.2.1'], ['><o:x>a</o:x>', 'cvc-datatype-valid.1.2.1'], ['><s>AAA=</s>', 'cvc-complex-type.4'],
    ['><s n="1"><g/></s>', 'cvc-type.3.1.2'], ['><v>abcd</v>', 'cvc-length-valid'], ['><v>abc</v><k:z/>', 'cvc-complex-type.2.4.c'],
    ['><a>2026-01-01</a><b>2026-01</b>', 'cvc-complex-type.2.4.a'], ['><k:n><o:x>a</o:x></k:n>', 'cvc-datatype-valid.1.2.1'],
  ]) assert.throws(() => v.validar(doc(corpo), 'grupo'), { codigo: regra }, corpo);
  const ids = { ...catalogo, raizes: { grupo: [['urn:t', 'r', '#i']] }, tipos: { ...catalogo.tipos, '#i': { k: 'c', m: 1, at: [], p: ['e', 0, -1, 'urn:t', 'q', '#q'] }, '#q': { k: 'c', m: 0, at: [['id', `${XS}ID`, 1, null]], p: null } } };
  assert.throws(() => new ValidadorXsd(ids).validar(analisarXml('<r xmlns="urn:t">texto<q id="x"/><q id="x"/></r>'), 'grupo'), { codigo: 'cvc-id.2' });
  const desconhecido = { ...catalogo, tipos: { ...catalogo.tipos, '#r': { k: 's', b: `${XS}duration`, ws: 'collapse', f: [] } } };
  assert.throws(() => new ValidadorXsd(desconhecido).validar(analisarXml('<r xmlns="urn:t">P1D</r>'), 'grupo'), { codigo: 'cvc-datatype-valid.1' });
  const unico = { raizes: { grupo: [['urn:t', 'r', '#u', [['pk', '*/*', '@n'], ['pk2', './*', '@m']]]] }, elementos: {}, tipos: { '#u': { k: 'c', m: 0, at: [], p: ['e', 0, -1, 'urn:t', 'g', '#g'] }, '#g': { k: 'c', m: 0, at: [['m', `${XS}string`, 0, null]], p: ['e', 0, -1, 'urn:t', 'h', '#h'] }, '#h': { k: 'c', m: 0, at: [['n', `${XS}string`, 0, null]], p: null } } };
  assert.equal(new ValidadorXsd(unico).validar(analisarXml('<r xmlns="urn:t"><g m="1"><h n="1"/><h/></g><g m="2"><h n="2"/></g></r>'), 'grupo'), true);
  assert.throws(() => new ValidadorXsd(unico).validar(analisarXml('<r xmlns="urn:t"><g><h n="1"/></g><g><h n="1"/></g></r>'), 'grupo'), { codigo: 'cvc-identity-constraint.4.1' });
  assert.throws(() => new ValidadorXsd({ ...unico, raizes: { grupo: [['urn:t', 'r', '#u', [['pk', 't:g', '@n']]]] } }).validar(analisarXml('<r xmlns="urn:t"/>'), 'grupo'), { codigo: 'cvc-identity-constraint' });
});

test('RTC-053 parser XML: rejeita DOCTYPE, entidades e malformação com posição; resolve namespaces e referências', async () => {
  const raiz = analisarXml('\uFEFF<?xml version="1.0" encoding="UTF-8"?><!--c--><?pi x?><a xmlns="urn:a" xmlns:b="urn:b" b:x="1&amp;2" y=\'&#x41;&#66;\'><b:c><![CDATA[<x>]]>&lt;&gt;&apos;&quot;</b:c><d/></a><!--fim-->');
  assert.deepEqual([raiz.ns, raiz.local, raiz.atributos], ['urn:a', 'a', [{ ns: 'urn:b', local: 'x', valor: '1&2' }, { ns: null, local: 'y', valor: 'AB' }]]);
  assert.deepEqual([raiz.filhos[0].ns, raiz.filhos[0].texto, raiz.filhos[1].ns], ['urn:b', '<x><>\'"', 'urn:a']);
  assert.equal(analisarXml('<a xml:lang="pt"/>').atributos[0].ns, 'http://www.w3.org/XML/1998/namespace');
  for (const [xml, linha, coluna] of [
    ['<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>', 1, 1], ['<a>\n<!DOCTYPE a></a>', 2, 1], ['<a>&x;</a>', 1, 4],
    ['<a>&amp</a>', 1, 4], ['<a>&#xFFFFFF;</a>', 1, 4], ['<a><b></a>', 1, 7], ['<a', 1, 3], ['texto<a/>', 1, 1],
    ['<a/><b/>', 1, 5], ['<p:a/>', 1, 1], ['<a b="1" b="2"/>', 1, 13], ['<a b=1/>', 1, 6], ['<a b="<"/>', 1, 7],
    ['<a\u0001/>', 1, 3], ['<?xml version="1.0" encoding="ISO-8859-1"?><a/>', 1, 1], ['<?xml encoding="UTF-8"?><a/>', 1, 1],
    ['<a><?xml version="1.0"?></a>', 1, 6], ['<a>]]></a>', 1, 4], ['<a><!-- -- --></a>', 1, 15], ['<a/>x', 1, 5],
    ['<a xmlns:p=""/>', 1, 1], ['<a xmlns:p="u" xmlns:q="u" p:x="1" q:x="2"/>', 1, 1], ['<a b="1"c="2"/>', 1, 9], ['<a>', 1, 4],
    ['<![CDATA[x]]><a/>', 1, 1], ['<a><![CDATA[x</a>', 1, 13], ['<a><!--x</a>', 1, 8], ['<a><?pi</a>', 1, 6], ['<a b="1/>', 1, 7], ['<1/>', 1, 2],
  ]) assert.throws(() => analisarXml(xml), error => error.linha === linha && error.coluna === coluna, xml);
  assert.throws(() => analisarXml(`${'<a>'.repeat(257)}${'</a>'.repeat(257)}`), /Profundidade/);
  await assert.rejects(() => servico.validar('<!DOCTYPE a><a/>', 'nfe', 'grupo'), { code: 'XML_INVALIDO', details: [{ field: 'xml', linha: 1, coluna: 1, regra: 'xml-bem-formado' }] });
});

test('RTC-053 regex XSD: âncoras, literais ^ e $, escapes de classe e construções não suportadas', () => {
  const re = padrao => new RegExp(traduzirPadraoXsd(padrao), 'u');
  assert.ok(re('[0-9]{2}').test('12') && !re('[0-9]{2}').test('123') && !re('[0-9]{2}').test('a12'));
  assert.ok(re('a^b$').test('a^b$') && re('a|b').test('b') && !re('a|b').test('ab'));
  assert.ok(re('.').test('x') && !re('.').test('\n'));
  assert.ok(re('\\d\\s\\i\\c').test('1 a-') && re('\\S\\I\\C').test('x1 ') && !re('\\S').test(' '));
  assert.ok(re('[\\s\\S]').test('\u00A0') && re('[\\s\\S]').test(' ') && re('[\\i\\c]').test('-'));
  assert.ok(re('\\w\\W').test('a!') && re('\\p{Lu}\\P{Lu}').test('Ab') && re('\\n\\r\\t').test('\n\r\t'));
  assert.ok(re('\\.\\-[\\-\\]a]').test('.-]') && re('[^]a]').test('b') && re('[]a]').test(']') && re('[[]').test('[') && re('a/b').test('a/b'));
  assert.ok(re('[\\d]').test('5') && re('\\D').test('x'));
  for (const padrao of ['[a-z-[aeiou]]', '\\p{IsBasicLatin}', '\\q']) assert.throws(() => traduzirPadraoXsd(padrao), Error, padrao);
});

test('RTC-053 validação HTTP: XML válido, 422 com posição, parâmetros, mídia, limite e logs sem conteúdo', async () => {
  const logs = [];
  const app = createApplication({ logger: event => logs.push(event) });
  const post = (corpo, suffix = '?tipo=nfe&subtipo=grupo', tipo = 'application/xml') => app.fetch(new Request(`http://localhost/calculadora/xml/validate${suffix}`, { method: 'POST', headers: tipo ? { 'content-type': tipo } : {}, body: corpo }));
  const ok = await post(GRUPO_NFE);
  assert.equal(ok.status, 200);
  const corpo = await ok.json();
  assert.deepEqual([corpo.valido, corpo.tipo, corpo.subtipo], [true, 'nfe', 'grupo']);
  assert.ok(corpo.nest_step);
  assert.equal((await post(NOTA_NFE, '?tipo=NFE&subtipo=NOTA', 'text/xml; charset=utf-8')).status, 200);
  const invalido = await post(GRUPO_NFE.replace('<vBC>249.30</vBC>', '<vBC>x</vBC>'));
  assert.equal(invalido.status, 422);
  const erro = await invalido.json();
  assert.equal(erro.error.code, 'XML_INVALIDO');
  assert.match(erro.error.message, /linha 26, coluna 11: cvc-pattern-valid/);
  assert.deepEqual(erro.error.details, [{ field: 'xml', linha: 26, coluna: 11, regra: 'cvc-pattern-valid' }]);
  assert.ok(!erro.error.message.includes('>x<') && erro.nest_step);
  for (const [resposta, status, code] of [
    [await post(GRUPO_NFE, '?tipo=xpto&subtipo=grupo'), 400, 'INVALID_PARAMETER'], [await post(GRUPO_NFE, '?tipo=nfe'), 400, 'INVALID_PARAMETER'],
    [await post(GRUPO_NFE, '?tipo=nfe&subtipo=grupo', 'application/json'), 415, 'UNSUPPORTED_MEDIA_TYPE'], [await post(GRUPO_NFE, '?tipo=nfe&subtipo=grupo', null), 415, 'UNSUPPORTED_MEDIA_TYPE'],
    [await post('   '), 400, 'INVALID_XML'], [await post(new Uint8Array([0x3c, 0x61, 0xff, 0x3e])), 400, 'INVALID_XML'],
    [await post(`<a>${'x'.repeat(1024 * 1024)}</a>`), 413, 'PAYLOAD_TOO_LARGE'],
  ]) {
    assert.equal(resposta.status, status);
    const falha = await resposta.json();
    assert.equal(falha.error.code, code);
    assert.ok(falha.nest_step);
  }
  const semCorpo = await app.fetch(new Request('http://localhost/calculadora/xml/validate?tipo=nfe&subtipo=grupo', { method: 'POST', headers: { 'content-type': 'application/xml' } }));
  assert.equal((await semCorpo.json()).error.code, 'INVALID_XML');
  const put = await app.fetch(new Request('http://localhost/calculadora/xml/validate', { method: 'PUT' }));
  assert.equal(put.headers.get('allow'), 'GET, HEAD, POST');
  assert.ok(logs.some(e => e.event === 'xml.validated' && e.tipo === 'nfe' && e.subtipo === 'grupo' && e.valido === true));
  assert.ok(logs.some(e => e.event === 'request.failed' && e.code === 'XML_INVALIDO'));
  assert.ok(!JSON.stringify(logs).includes('550001'));
  const operacao = (await (await app.fetch(new Request('http://localhost/openapi.json'))).json()).paths['/calculadora/xml/validate'].post;
  assert.deepEqual(operacao.security, []);
  assert.equal(operacao['x-human-usable'], true);
  assert.ok(operacao.requestBody.content['application/xml']);
});
