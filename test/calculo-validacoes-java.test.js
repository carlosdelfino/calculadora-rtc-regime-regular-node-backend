/**
 * Confere as rejeições e indicadores do motor Node contra os testes de validação do Java 1.8.0.
 * Cada vetor de entradas/validacoes espera uma exceção cujo código vem do ProblemType Java;
 * vetores @Disabled no Java (5, 9, 14 e 16) não são usados.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';

const ler = nome => JSON.parse(readFileSync(new URL(`./fixtures/java-validacoes/${nome}`, import.meta.url), 'utf8'));
const app = createApplication({ logger: () => {} });
const post = (caminho, corpo) => app.fetch(new Request(`http://localhost${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }));
const observar = entrada => ServiceFactory.createCalculoTributos().calcularRegimeGeral({ id: '1', versao: '1', ...entrada }, true);
const codigoObservado = entrada => {
  try { return observar(entrada).objetos.flatMap(o => o.erros ?? []).map(e => e.code)[0] ?? null; }
  catch (error) { return error.details?.[0]?.code ?? null; }
};

/** Vetor Java → [código ProblemType esperado, status HTTP esperado no Java]. */
const VETORES = {
  Teste_validacao_1_NcmNaoEncontradaException: ['REG-002', 404], Teste_validacao_2_NcmNaoVinculadaException: ['REG-011', 422],
  Teste_validacao_3_NbsNaoEncontradaException: ['REG-003', 404], Teste_validacao_4_NbsNaoVinculadaException: ['REG-012', 422],
  Teste_validacao_6_NcmNbsSimultaneasException: ['REG-001', 422], Teste_validacao_7_ClassificacaoTributariaNaoEncontradaException: ['REG-005', 404],
  Teste_validacao_8_ClassificacaoTributariaNaoVinculadaException: ['REG-006', 422], Teste_validacao_10_SituacaoTributariaNaoEncontradaException: ['REG-004', 404],
  Teste_validacao_12_IncompatibilidadeSuspensaoException: ['REG-010', 422], Teste_validacao_13_TributacaoRegularNaoInformadaException: ['REG-009', 422],
  Teste_validacao_15_ImpostoSeletivoNaoInformadoException: ['REG-013', 422], Teste_validacao_17_MunicipioNaoEncontradoException: ['REG-019', 404],
  Teste_validacao_18_UfNaoEncontradaException: ['REG-020', 404], Teste_validacao_19_MunicipioNaoPertencenteException: ['REG-018', 422],
  Teste_validacao_21_DataFatoGeradorNaoInformadaException: ['REG-021', 400], Teste_validacao_22_ErroFaltaImplementacaoException: ['CAL-007', 422],
  Teste_validacao_23_BaseCalculoNaoInformadaException: ['REG-025', 422], Teste_validacao_24_BaseCalculoInconsistenteException: ['REG-026', 422],
  Teste_validacao_25_BaseCalculoMenorBaseCalculoImpostoSeletivoException: ['REG-027', 422],
};

test('RTC-056 validações Java: cada vetor gera o código do ProblemType e status 4xx equivalente', async () => {
  for (const [nome, [codigo, status]] of Object.entries(VETORES)) {
    const entrada = ler(`${nome}.json`);
    const resposta = await post('/calculadora/regime-geral', entrada);
    assert.equal(resposta.status, status, nome);
    assert.ok((await resposta.json()).nest_step, nome);
    assert.equal(codigoObservado(entrada), codigo, nome);
  }
  for (const nome of ['Teste_validacao_11_NomenclaturaException', 'Teste_validacao_99']) assert.equal((await post('/calculadora/regime-geral', ler(`${nome}.json`))).status, 200, nome);
  assert.equal((await post('/calculadora/regime-geral', ler('Teste_validacao_88.json'))).status >= 400, true);
  const naoImplementado = observar(ler('Teste_validacao_22_ErroFaltaImplementacaoException.json')).objetos[0];
  assert.equal(naoImplementado.estadoItem, 'NAO_IMPLEMENTADO');
  assert.equal(naoImplementado.erros[0].pointer, '#/itens/0/cClassTrib');
});

test('RTC-056 tipos de DF-e: tratados calculam e não tratados retornam 422 REG-038 (Teste_validacao_26)', async () => {
  const base = ler('Teste_validacao_26_TipoDfeNaoTratadoException.json');
  for (const tpDoc of [55, 57, 62, 63, 65, 66, 67, 75, 76, 83, 91]) assert.equal((await post('/calculadora/regime-geral', { ...base, tpDoc })).status, 200, `tpDoc ${tpDoc}`);
  for (const tpDoc of [77, 94, 95, 96]) {
    const resposta = await post('/calculadora/regime-geral', { ...base, tpDoc });
    assert.equal(resposta.status, 422, `tpDoc ${tpDoc}`);
    assert.equal(codigoObservado({ ...base, tpDoc }), 'REG-038', `tpDoc ${tpDoc}`);
  }
});

test('RTC-056 alíquotas nominais por ano do fato gerador (Teste_validacao_AliquotasNominaisPorAnoFatoGerador)', async () => {
  const base = () => ler('Teste_validacao_15_ImpostoSeletivoNaoInformadoException.json');
  const is = { cst: '000', cClassTrib: '000001', baseCalculo: '100', quantidade: '1', unidade: 'UN' };
  const com = (ajuste, data) => { const e = base(); if (data) e.dataHoraEmissao = data; ajuste(e.itens[0]); return e; };
  const em2026 = '2026-08-30T03:00:00-03:00';
  assert.equal(codigoObservado(com(() => {}, em2026)), 'REG-036');
  assert.equal(codigoObservado(com(i => { i.aliquotasNominais = { impostoSeletivo: { adValorem: 10 } }; }, em2026)), 'REG-036');
  const via = await post('/calculadora/regime-geral', com(() => {}, em2026));
  assert.equal(via.status, 422);
  assert.equal((await post('/calculadora/regime-geral', com(i => { delete i.aliquotasNominais; }, em2026))).status, 200);
  assert.equal(codigoObservado(com(i => { delete i.aliquotasNominais; i.impostoSeletivo = { ...is }; }, em2026)), 'REG-004');
  assert.equal(codigoObservado(com(i => { delete i.aliquotasNominais; })), 'REG-037');
  assert.equal(codigoObservado(com(i => { i.aliquotasNominais = { cbs: 8.4 }; })), 'REG-037');
  assert.equal(codigoObservado(com(i => { i.impostoSeletivo = { ...is }; })), 'REG-035');
  assert.equal(codigoObservado(com(i => { i.impostoSeletivo = { ...is, cst: '999' }; })), 'REG-004');
  assert.equal(codigoObservado(com(i => { i.impostoSeletivo = { ...is, cClassTrib: '999999' }; })), 'REG-005');
  assert.equal(codigoObservado(com(i => { i.impostoSeletivo = { ...is, cClassTrib: '100001' }; })), 'REG-006');
  const calculado = await post('/calculadora/regime-geral', com(i => { i.impostoSeletivo = { ...is }; i.aliquotasNominais.impostoSeletivo = { adValorem: 13 }; }));
  assert.equal(calculado.status, 200);
  const corpo = await calculado.json();
  assert.equal(corpo.objetos[0].calculoSimulado, true);
  assert.ok(corpo.total);
});

test('RTC-056 indicadores gRed e gDif como os testes Java de indicadores', () => {
  const grupo = nome => ServiceFactory.createCalculoTributos().calcularRegimeGeral(ler(`indicadores/Teste_indicador_gRed_${nome}.json`)).objetos[0].tribCalc.IBSCBS.gIBSCBS;
  const tributos = g => [g.gCBS, g.gIBSUF, g.gIBSMun];
  assert.ok(tributos(grupo('1_presente')).every(t => t.gRed && t.gRed.pRedAliq != null && t.gRed.pAliqEfet != null));
  assert.ok(tributos(grupo('2_ausente')).every(t => t.gRed === null));
  const regular = grupo('3_tributacaoRegular');
  assert.ok(regular.gTribRegular && tributos(regular).every(t => t.gRed === null));
  assert.ok(tributos(grupo('4_cst515')).every(t => t.gRed && t.gDif));
});
