/**
 * Cobre as consultas de situações e classificações tributárias portadas do
 * DadosAbertosService Java, com os vetores dos testes Teste_dadosabertos_3/4/5/9/10/11/13.
 * Usa o catálogo versionado real gerado do Flyway SQL.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';
import { ClassificacoesTributariasService, normalizarSiglaDfe } from '../src/domain/classificacoes-tributarias.js';

const logs = [];
const app = createApplication({ logger: entry => logs.push(entry) });
const get = (path, method = 'GET') => app.fetch(new Request(`http://localhost/calculadora/dados-abertos/${path}`, { method }));
const corpo = async (path, status = 200) => { const r = await get(path); assert.equal(r.status, status, path); return r.json(); };

test('RTC-025 situações CBS/IBS aninhadas: com/sem DF-e, normalização, cache e vigência', async () => {
  const resposta = await get('situacoes-tributarias/cbs-ibs?siglaDfe=NFE&data=2027-01-01');
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get('cache-control'), 'public, max-age=3600');
  const nfe = await resposta.json();
  assert.deepEqual(Object.keys(nfe[0]), ['id', 'codigo', 'descricao', 'classificacoesTributarias']);
  assert.equal(nfe[0].codigo, '000');
  assert.deepEqual(nfe.map(c => c.codigo), [...nfe.map(c => c.codigo)].sort());
  assert.deepEqual(await corpo('situacoes-tributarias/cbs-ibs?siglaDfe=nf-e%20&data=2027-01-01'), nfe);
  const todos = await corpo('situacoes-tributarias/cbs-ibs?data=2027-01-01');
  assert.ok(todos.length > nfe.length && todos.every(c => c.classificacoesTributarias.length > 0));
  assert.deepEqual(await corpo('situacoes-tributarias/cbs-ibs?siglaDfe=%20&data=2027-01-01'), todos);
  assert.deepEqual(await corpo('situacoes-tributarias/cbs-ibs?siglaDfe=NFE&data=1980-01-01'), []);
  assert.deepEqual(await corpo('situacoes-tributarias/cbs-ibs?data=1980-01-01'), []);
  const invalida = await corpo('situacoes-tributarias/cbs-ibs?siglaDfe=XXXX&data=2027-01-01', 422);
  assert.equal(invalida.error.code, 'SIGLA_DFE_NAO_ENCONTRADA');
  assert.equal(invalida.error.message, 'Sigla DFe inválida: XXXX');
});

test('RTC-025 situações IS aninhadas e lista plana de CST do IS', async () => {
  const is = await corpo('situacoes-tributarias/is?data=2027-03-01');
  assert.ok(is.length > 0 && is[0].id && is[0].classificacoesTributarias.length > 0);
  assert.deepEqual(await corpo('situacoes-tributarias/is?siglaDfe=NFCe&data=2027-03-01'), is);
  assert.deepEqual(await corpo('situacoes-tributarias/is?siglaDfe=NFSe&data=2027-03-01'), []);
  assert.equal((await corpo('situacoes-tributarias/is?siglaDfe=XXXX&data=2027-03-01', 422)).error.code, 'SIGLA_DFE_NAO_ENCONTRADA');
  assert.deepEqual(await corpo('situacoes-tributarias/is?data=2026-12-31'), []);
  const planas = await corpo('situacoes-tributarias/imposto-seletivo?data=2027-03-01');
  assert.deepEqual(planas.map(s => s.codigo), is.map(s => s.codigo));
  assert.deepEqual(Object.keys(planas[0]), ['id', 'codigo', 'descricao']);
  assert.deepEqual(await corpo('situacoes-tributarias/imposto-seletivo?data=2026-06-01'), []);
});

test('RTC-025 classificação CBS/IBS por código: todas as propriedades e tpRBSN', async () => {
  const c = await corpo('classificacoes-tributarias/cbs-ibs/class-trib/000001?data=2027-01-01');
  assert.equal(c.codigo, '000001');
  assert.equal(c.incompativelComSuspensao, false);
  assert.equal(c.exigeGrupoDesoneracao, false);
  assert.equal(c.tipoReceitaBrutaSimplesNacional, 1);
  for (const campo of ['descricao', 'tipoAliquota', 'nomenclatura', 'descricaoTratamentoTributario', 'possuiPercentualReducao', 'indicaApropriacaoCreditoAdquirenteCbs', 'indicaCreditoPresumidoAdquirente', 'tiposDfeClassificacao', 'dataAtualizacao', 'nest_step']) assert.notEqual(c[campo], undefined, campo);
  assert.equal((await corpo('classificacoes-tributarias/cbs-ibs/class-trib/410002?data=2026-08-07')).tipoReceitaBrutaSimplesNacional, 0);
  const reduzida = await corpo('classificacoes-tributarias/cbs-ibs/class-trib/200032?data=2026-01-01');
  assert.equal(reduzida.percentualReducaoCbs, 60);
  assert.equal(reduzida.percentualReducaoIbsMun, 60);
  assert.deepEqual(reduzida.tiposDfeClassificacao[0], { tipo: 55, sigla: 'NF-e', descricao: 'Nota Fiscal Eletrônica' });
  for (const [codigo, data] of [['999999', '2027-01-01'], ['000001', '1980-01-01'], ['999999', '1980-01-01']]) {
    const erro = await corpo(`classificacoes-tributarias/cbs-ibs/class-trib/${codigo}?data=${data}`, 404);
    assert.equal(erro.error.code, 'CLASSIFICACAO_NAO_ENCONTRADA');
    assert.equal(erro.error.message, `Classificação tributária não encontrada para código ${codigo} e data ${data} (CBS e IBS)`);
  }
});

test('RTC-025 classificações IS: lista com warning a partir de 2027 e consulta por código', async () => {
  const lista = await get('classificacoes-tributarias/imposto-seletivo?data=2027-03-01');
  assert.equal(lista.headers.get('x-warning-dados-simulados'), '1');
  const itens = await lista.json();
  assert.ok(itens.length > 0 && itens.every(c => c.dataAtualizacao === undefined && c.indicaApropriacaoCreditoAdquirenteCbs === false));
  assert.ok(logs.some(l => l.event === 'calculation.simulated-data' && l.kind === 'dados-abertos'));
  const antes = await get('classificacoes-tributarias/imposto-seletivo?data=2026-06-01');
  assert.equal(antes.headers.get('x-warning-dados-simulados'), null);
  assert.deepEqual(await antes.json(), []);
  const c = await corpo('classificacoes-tributarias/is/class-trib/000001?data=2027-03-01');
  assert.equal(c.codigo, '000001');
  assert.equal(c.descricaoTratamentoTributario, 'Tributação pelo Imposto Seletivo - Com Cálculo');
  assert.equal(c.tipoReceitaBrutaSimplesNacional, undefined);
  for (const [codigo, data] of [['999999', '2027-03-01'], ['000001', '1980-01-01']]) {
    assert.equal((await corpo(`classificacoes-tributarias/is/class-trib/${codigo}?data=${data}`, 404)).error.message, `Classificação tributária não encontrada para código ${codigo} e data ${data} (IS)`);
  }
});

test('RTC-025 classificações por CST e endpoint legado por ID de situação', async () => {
  const cbs = await corpo('classificacoes-tributarias/cbs-ibs/000?data=2026-01-01');
  assert.ok(cbs.length > 0 && cbs.every(c => c.dataAtualizacao));
  assert.ok((await corpo('classificacoes-tributarias/imposto-seletivo/000?data=2027-03-01')).length > 0);
  // Java 1.8.0: vigência do IS a partir de 2027-03-01.
  assert.deepEqual(await corpo('classificacoes-tributarias/imposto-seletivo/000?data=2027-02-28'), []);
  assert.deepEqual(await corpo('classificacoes-tributarias/imposto-seletivo/000?data=2026-01-01'), []);
  assert.deepEqual(await corpo('classificacoes-tributarias/cbs-ibs/010?data=2025-01-01'), []);
  assert.deepEqual(await corpo('classificacoes-tributarias/cbs-ibs/abc?data=2026-01-01'), []);
  const legado = await corpo('classificacoes-tributarias/1?data=2026-01-01');
  assert.deepEqual(legado.map(c => c.codigo), cbs.map(c => c.codigo));
  assert.equal((await corpo('classificacoes-tributarias/x1?data=2026-01-01', 422)).error.details[0].field, 'idSituacaoTributaria');
});

test('RTC-025 validade de classificação por DF-e e precedência 404 antes de 422', async () => {
  const nfse = await corpo('classificacoes-tributarias/cbs-ibs/NFSe/000001?data=2026-01-01');
  assert.deepEqual(nfse, { siglaDfeInformado: 'NFSe', validoParaSiglaDfeInformado: true, nomenclatura: 'NBS ou NCM', exigeGrupoTributacaoRegular: false, permiteDiferimento: false, possibilidadeCreditoPresumido: false, exigeGrupoIbsCbs: true, nest_step: nfse.nest_step });
  assert.equal((await corpo('classificacoes-tributarias/cbs-ibs/NFSe/200032?data=2026-01-01')).validoParaSiglaDfeInformado, false);
  assert.equal((await corpo('classificacoes-tributarias/cbs-ibs/nf-e/200032?data=2026-01-01')).validoParaSiglaDfeInformado, true);
  assert.equal((await corpo('classificacoes-tributarias/cbs-ibs/XXXX/999999?data=2026-01-01', 404)).error.message, 'Classificação tributária não encontrada para código 999999 e data 2026-01-01 (XXXX)');
  assert.equal((await corpo('classificacoes-tributarias/cbs-ibs/XXXX/000001?data=2026-01-01', 422)).error.code, 'SIGLA_DFE_NAO_ENCONTRADA');
  assert.equal((await corpo('classificacoes-tributarias/cbs-ibs/%E0%A4%A/000001?data=2026-01-01', 400)).error.code, 'INVALID_PATH');
});

test('RTC-026 transporte: data obrigatória, métodos, rotas não portadas e OpenAPI', async () => {
  for (const path of ['situacoes-tributarias/cbs-ibs', 'classificacoes-tributarias/cbs-ibs', 'classificacoes-tributarias/cbs-ibs/class-trib/000001?data=2026-02-30', 'classificacoes-tributarias/imposto-seletivo']) {
    assert.equal((await corpo(path, 422)).error.details[0].field, 'data');
  }
  const post = await get('classificacoes-tributarias/cbs-ibs?data=2026-01-01', 'POST');
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  const head = await get('situacoes-tributarias/is?data=2027-01-01', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  for (const path of ['classificacoes-tributarias/cbs-ibs/a/b/c']) {
    assert.equal((await corpo(path, 404)).error.code, 'NOT_FOUND', path);
  }
  const schema = await (await app.fetch(new Request('http://localhost/openapi.json'))).json();
  const legado = schema.paths['/calculadora/dados-abertos/classificacoes-tributarias/{idSituacaoTributaria}'].get;
  assert.equal(legado.deprecated, true);
  assert.deepEqual(legado.security, []);
  assert.ok(schema.paths['/calculadora/dados-abertos/classificacoes-tributarias/imposto-seletivo'].get.responses['200'].headers['x-warning-dados-simulados']);
  assert.ok(schema.paths['/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/{siglaDfe}/{cClassTrib}'].get.parameters.some(p => p.name === 'siglaDfe' && p.in === 'path'));
  assert.ok(logs.every(l => !JSON.stringify(l).includes('000001')), 'logs não devem conter códigos consultados');
});

test('RTC-025 serviço: normalização de sigla, catálogo substituível e junções', () => {
  assert.equal(normalizarSiglaDfe(' nf-e_ abi '), 'NFEABI');
  assert.equal(normalizarSiglaDfe(undefined), '');
  const vig = ['2026-01-01', null];
  const catalogo = {
    situacoes: [[1, '000', 'Integral', ...vig, 1, 0, 1], [2, '200', 'Redução', ...vig, 1, 1, 0]],
    classificacoes: [
      [10, '000002', 'B', 1, 'Padrão', 'NCM', 1, 0, 0, 0, null, ...vig, 1, 'inválida', 3],
      [11, '000001', 'A', 1, 'Padrão', 'NBS', 0, 0, 0, 0, 'Manutenção', ...vig, 0, '2026-10-01', null],
      [12, '200001', 'C', 2, 'Padrão', null, 0, 0, 0, 0, null, ...vig, 0, null, null],
    ],
    tratamentosClassificacao: [[10, 1, ...vig], [11, 1, ...vig], [12, 99, ...vig]],
    tratamentos: [[1, 'Integral', 0, 1, 0, ...vig]],
    tributosSituacao: [[1, 2, ...vig], [1, 3, ...vig], [2, 2, ...vig]],
    tributos: [[2, 'CBS', ...vig], [3, 'IBSUF', ...vig]],
    percentuaisReducao: [[10, 2, 10, ...vig], [10, 2, 20, ...vig]],
    tiposDfeClassificacao: [[11, 5, ...vig], [11, 7, ...vig]],
    tiposDfe: [[5, 'NFS-e', 'Serviços', 91]],
  };
  const s = new ClassificacoesTributariasService(catalogo);
  const lista = s.consultarClassificacoesCbsIbs('2026-01-01');
  assert.deepEqual(lista.map(c => c.codigo), ['000001', '000002', '000002'], 'ordenado e multiplicado pelo LEFT JOIN de percentuais');
  assert.deepEqual(lista.slice(1).map(c => c.percentualReducaoCbs), [10, 20]);
  assert.equal(lista[1].dataAtualizacao, undefined);
  assert.equal(lista[1].exigeGrupoDesoneracao, true);
  assert.equal(lista[0].creditoOperacaoAntecedente, 'Manutenção');
  assert.deepEqual(lista[0].tiposDfeClassificacao, [{ tipo: 91, sigla: 'NFS-e', descricao: 'Serviços' }]);
  assert.equal(lista[1].tipoReceitaBrutaSimplesNacional, undefined);
  assert.equal(s.consultarClassificacaoCbsIbsPorCodigo('000002', '2026-01-01').tipoReceitaBrutaSimplesNacional, 3);
  assert.deepEqual(s.consultarCstsComClassificacoesCbsIbs(undefined, '2026-01-01').map(c => [c.codigo, c.classificacoesTributarias.map(x => x.codigo)]), [['000', ['000001', '000002']], ['200', ['200001']]]);
  assert.deepEqual(s.consultarClassificacoesPorCst('200', 'cbsIbs', '2026-01-01'), [], 'tratamento inexistente elimina a linha (INNER JOIN)');
  assert.equal(s.consultarValidadeDfe('NFSE', '000001', '2026-01-01').permiteDiferimento, true);
  assert.equal(s.consultarValidadeDfe('NFSE', '000002', '2026-01-01').possibilidadeCreditoPresumido, true);
  assert.equal(s.warningDadosSimulados('2026-12-31'), undefined);
  assert.equal(s.warningDadosSimulados('2027-01-01'), 1);
});
