/**
 * Cobre o último subconjunto de dados abertos portado do DadosAbertosService
 * Java: fundamentações, alíquotas por ente, grupos de DF-e e de atores,
 * nomenclatura, redutores, transferências, validadores NBS/NCM aplicável,
 * classificações por NBS e por atores, e versão da base.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';
import { DadosAbertosAuxiliaresService } from '../src/domain/dados-abertos-auxiliares.js';

const app = createApplication({ logger: () => {} });
const get = (path, method = 'GET') => app.fetch(new Request(`http://localhost${path}`, { method }));
const BASE = '/calculadora/dados-abertos';

test('RTC-028 auxiliares: fundamentações legais vigentes sem Imposto Seletivo', async () => {
  const resposta = await get(`${BASE}/fundamentacoes-legais?data=2026-06-01`);
  assert.equal(resposta.status, 200);
  const lista = await resposta.json();
  assert.equal(lista.length, 170);
  const primeira = lista[0];
  assert.equal(primeira.codigoClassificacaoTributaria, '000001');
  assert.equal(primeira.codigoSituacaoTributaria, '000');
  assert.equal(primeira.conjuntoTributo, 'CBS e IBS');
  assert.equal(primeira.texto, 'Regra Geral');
  assert.ok(lista.every(f => f.conjuntoTributo === 'CBS e IBS'));
  const datas = ['2025-06-01', '2026-01-01', '2027-01-01', '2030-06-01'];
  for (const d of datas) {
    const corpo = await (await get(`${BASE}/fundamentacoes-legais?data=${d}`)).json();
    assert.ok(corpo.every(f => f.conjuntoTributo === 'CBS e IBS'));
    const codigos = corpo.map(f => f.codigoClassificacaoTributaria);
    assert.deepEqual(codigos, [...codigos].sort());
  }
  assert.equal((await get(`${BASE}/fundamentacoes-legais?data=xx`)).status, 422);
});

test('RTC-028 auxiliares: alíquota por união, UF e município', async () => {
  const uniao = await get(`${BASE}/aliquota-uniao?data=2026-06-01`);
  assert.equal(uniao.status, 200);
  assert.equal((await uniao.json()).aliquotaReferencia, 0.9);
  const uf = await get(`${BASE}/aliquota-uf?codigoUf=33&data=2026-06-01`);
  assert.equal((await uf.json()).aliquotaReferencia, 0.1);
  const municipio = await get(`${BASE}/aliquota-municipio?codigoMunicipio=3550308&data=2026-06-01`);
  assert.equal((await municipio.json()).aliquotaReferencia, 0);
  // Java 1.8.0 (V0078): referência de 2027 (CBS 10,4%; IBS UF/Mun 0,05%) com aviso de simulação; 2028 ainda sem catálogo.
  const uniao2027 = await get(`${BASE}/aliquota-uniao?data=2027-01-01`);
  assert.equal((await uniao2027.json()).aliquotaReferencia, 10.4);
  assert.equal(uniao2027.headers.get('x-warning-dados-simulados'), '1');
  assert.equal((await (await get(`${BASE}/aliquota-uf?codigoUf=33&data=2027-06-01`)).json()).aliquotaReferencia, 0.05);
  assert.equal((await get(`${BASE}/aliquota-uniao?data=2028-01-01`)).status, 404);
  assert.equal((await get(`${BASE}/aliquota-uf?data=2026-06-01`)).status, 422);
  assert.equal((await get(`${BASE}/aliquota-uf?codigoUf=abc&data=2026-06-01`)).status, 400);
  assert.equal((await get(`${BASE}/aliquota-uniao?data=2020-01-01`)).status, 404);
});

test('RTC-028 auxiliares: grupos de DF-e com cache e ordem do Java', async () => {
  const resposta = await get(`${BASE}/dfe/grupos?data=2026-06-01`);
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get('cache-control'), 'public, max-age=3600');
  const grupos = await resposta.json();
  const mercadorias = grupos[0];
  assert.equal(mercadorias.titulo, 'MERCADORIAS');
  assert.deepEqual(mercadorias.tipos.map(t => t.codigo), ['NFE', 'NFCE']);
  assert.equal(mercadorias.tipos[0].modelo, '55');
  assert.equal(typeof mercadorias.tipos[0].suportado, 'boolean');
  assert.equal(typeof mercadorias.tipos[0].permiteNcmZero, 'boolean');
  const nfse = grupos.flatMap(g => g.tipos).find(t => t.codigo === 'NFSE');
  assert.ok(nfse);
  const tipos = grupos.flatMap(g => g.tipos.map(t => t.codigo));
  for (const codigo of tipos) assert.ok(!/[ \-_]/.test(codigo), `${codigo} não normalizado`);
});

test('RTC-028 auxiliares: grupos de atores com filtro de papel', async () => {
  const todos = await (await get(`${BASE}/ator/grupos?data=2026-06-01`)).json();
  assert.ok(todos.length > 10);
  assert.equal(todos[0].id, 1);
  const fornecedores = await (await get(`${BASE}/ator/grupos?data=2026-06-01&papel=FORNECEDOR`)).json();
  const adquirentes = await (await get(`${BASE}/ator/grupos?data=2026-06-01&papel=ADQUIRENTE`)).json();
  assert.ok(fornecedores.length < todos.length && adquirentes.length < todos.length);
  assert.ok(fornecedores.every(g => g.atores.length > 0));
  assert.ok(adquirentes.every(g => g.atores.length > 0));
  const invalido = await get(`${BASE}/ator/grupos?data=2026-06-01&papel=XX`);
  assert.equal(invalido.status, 400);
});

test('RTC-028 auxiliares: nomenclatura por DF-e incluindo exceções 200038 e 515001', async () => {
  const nfe = await get(`${BASE}/nomenclatura/nf-e/200038?data=2026-06-01`);
  assert.equal(nfe.status, 200);
  assert.equal((await nfe.json()).nomenclatura, 'EXCECAO_NCM');
  const nfse = await get(`${BASE}/nomenclatura/nfse/200038?data=2026-06-01`);
  assert.equal((await nfse.json()).nomenclatura, 'EXCECAO_NBS');
  const mista = await get(`${BASE}/nomenclatura/nfse/515001?data=2026-06-01`);
  assert.equal((await mista.json()).nomenclatura, 'EXCECAO_NBS');
  const nbs = await get(`${BASE}/nomenclatura/nfse/200028?data=2026-06-01`);
  const corpoNbs = await nbs.json();
  assert.equal(corpoNbs.nomenclatura, 'NBS');
  assert.equal(corpoNbs.obrigatorio, true);
  const sem = await get(`${BASE}/nomenclatura/cte/200038?data=2026-06-01`);
  const corpoSem = await sem.json();
  assert.equal(corpoSem.nomenclatura, 'SEM');
  assert.equal(corpoSem.obrigatorio, false);
  const inexistente = await get(`${BASE}/nomenclatura/nfe/999999?data=2026-06-01`);
  assert.equal(inexistente.status, 404);
  const siglaInvalida = await get(`${BASE}/nomenclatura/xx/200038?data=2026-06-01`);
  assert.equal(siglaInvalida.status, 422);
  const precedencia = await get(`${BASE}/nomenclatura/xx/999999?data=2026-06-01`);
  assert.equal(precedencia.status, 404);
});

test('RTC-028 auxiliares: redutores e transferências completas com cache', async () => {
  const redutores = await get(`${BASE}/redutores-compra-governamental`);
  assert.equal(redutores.headers.get('cache-control'), 'public, max-age=3600');
  const lista = await redutores.json();
  assert.equal(lista[0].valor, 0);
  assert.equal(lista[0].inicioVigencia, '2026-01-01');
  const cbs = await (await get(`${BASE}/transferencias-cbs`)).json();
  assert.equal(cbs[0].valor, 0);
  assert.equal(cbs[0].fimVigencia, '2028-12-31');
  assert.equal(cbs[cbs.length - 1].valor, 100);
  assert.equal(cbs[cbs.length - 1].inicioVigencia, '2033-01-01');
  const ibs = await (await get(`${BASE}/transferencias-ibs`)).json();
  assert.deepEqual(ibs, [
    { valor: 0, inicioVigencia: '2026-01-01', fimVigencia: '2026-12-31' },
    { valor: 100, inicioVigencia: '2027-01-01' },
  ]);
});

test('RTC-028 auxiliares: validadores NBS/NCM aplicável com regras A/E/S', async () => {
  const valido = await get(`${BASE}/classificacoes-tributarias/nbs-aplicavel?cClassTrib=200028&nbs=122012000&dataOcorrenciaFatoGerador=2026-06-01`);
  assert.equal((await valido.json()).valido, true);
  const invalido = await get(`${BASE}/classificacoes-tributarias/nbs-aplicavel?cClassTrib=200028&nbs=122012001&dataOcorrenciaFatoGerador=2026-06-01`);
  assert.equal((await invalido.json()).valido, false);
  const semAnexo = await get(`${BASE}/classificacoes-tributarias/nbs-aplicavel?cClassTrib=000001&nbs=101011100&dataOcorrenciaFatoGerador=2026-06-01`);
  assert.equal((await semAnexo.json()).valido, true);
  const ncmValido = await get(`${BASE}/classificacoes-tributarias/ncm-aplicavel?cClassTrib=200003&ncm=10064000&dataOcorrenciaFatoGerador=2026-06-01`);
  assert.equal((await ncmValido.json()).valido, true);
  const ncmInvalido = await get(`${BASE}/classificacoes-tributarias/ncm-aplicavel?cClassTrib=200003&ncm=99999999&dataOcorrenciaFatoGerador=2026-06-01`);
  assert.equal((await ncmInvalido.json()).valido, false);
  assert.equal((await get(`${BASE}/classificacoes-tributarias/nbs-aplicavel?cClassTrib=200028&nbs=123&dataOcorrenciaFatoGerador=2026-06-01`)).status, 422);
  assert.equal((await get(`${BASE}/classificacoes-tributarias/ncm-aplicavel?cClassTrib=200003&ncm=123&dataOcorrenciaFatoGerador=2026-06-01`)).status, 422);
  assert.equal((await get(`${BASE}/classificacoes-tributarias/nbs-aplicavel?cClassTrib=999999&nbs=122012000&dataOcorrenciaFatoGerador=2026-06-01`)).status, 404);
  const formato = await (await get(`${BASE}/classificacoes-tributarias/nbs-aplicavel?cClassTrib=200028&nbs=122012000&dataOcorrenciaFatoGerador=2026-06-01`)).json();
  assert.deepEqual(Object.keys(formato).filter(k => k !== 'nest_step'),
    ['cClassTrib', 'nbs', 'dataOcorrenciaFatoGerador', 'valido']);
});

test('RTC-028 auxiliares: classificações por NBS e por atores', async () => {
  const porNbs = await get(`${BASE}/classificacoes-tributarias/nbs?nbs=122012000&data=2026-06-01`);
  assert.equal(porNbs.status, 200);
  const codigos = await porNbs.json();
  assert.ok(codigos.includes('200028'));
  assert.ok(codigos.every(c => /^\d{6}$/.test(c)));
  assert.equal((await get(`${BASE}/classificacoes-tributarias/nbs?nbs=115122000&data=2026-06-01`)).status, 404);
  const porAtores = await get(`${BASE}/classificacoes-tributarias/cbs-ibs/por-atores?data=2026-06-01`);
  const lista = await porAtores.json();
  assert.ok(lista.length > 0);
  const filtrada = await get(`${BASE}/classificacoes-tributarias/cbs-ibs/por-atores?data=2026-06-01&fornecedor=22&adquirente=45`);
  assert.equal(filtrada.status, 200);
  const atorInvalido = await get(`${BASE}/classificacoes-tributarias/cbs-ibs/por-atores?data=2026-06-01&fornecedor=abc`);
  assert.equal(atorInvalido.status, 400);
});

test('RTC-028 auxiliares: catálogo injetável cobre ramos internos', () => {
  const vig = ['2026-01-01', null];
  const vazio = {
    fundamentacoesClassificacao: [[10, 1, ...vig], [11, 2, ...vig]],
    fundamentacoesLegais: [[1, 'T1', 'TC1', 'REF1'], [2, 'T2', 'TC2', 'REF2']],
    aliquotasReferencia: [[9, 0.5, 2, ...vig]],
    aliquotasPadrao: [[9, 0.7, null, 33, 'PROPRIA', ...vig]],
    gruposDfe: [], tiposDfeCompletos: [], gruposAtor: [], atores: [], atorClassificacao: [],
    ncmAplicaveis: [], nbsAplicaveis: [], excecoesNcmAplicavel: [], excecoesNbsAplicavel: [],
    nbsDescricoes: [], classificacoesCbsIbs: [], redutoresCompraGovernamental: [],
    transferenciasCbs: [], versaoBaseDados: [[1, '2026-01-01 00:00:00', 'Base inicial', 'V0001']],
  };
  const classificacoes = {
    classificacoes: [
      [10, '900001', 'Com tributo', 1, 'Padrão', 'NBS', 0, 0, 0, 0, null, ...vig],
      [11, '900002', 'Sem tributo', 2, 'Padrão', 'NBS', 0, 0, 0, 0, null, ...vig],
    ],
    situacoes: [[1, '000', 'Integral', ...vig], [2, '999', 'Órfã', ...vig]],
    tributosSituacao: [[1, 1, ...vig]],
    tiposDfe: [], tiposDfeClassificacao: [],
  };
  const s = new DadosAbertosAuxiliaresService({ catalogo: vazio, classificacoes, versaoApp: '1.2.3-SNAPSHOT-abc', ambiente: 'local' });
  // linha da classificação 10 (tributo IS) é excluída; a 11 falha por tributo ausente
  assert.throws(() => s.consultarFundamentacoesLegais('2026-06-01'), /não encontrado/i);
  assert.equal(s.consultarAliquota(2, 33, null, '2026-06-01').aliquotaPropria, 0.7);
  assert.equal(s.consultarAliquota(2, 33, null, '2026-06-01').formaAplicacao, 'PROPRIA');
  assert.equal(s.consultarAliquota(2, 11, null, '2026-06-01').aliquotaPropria, undefined);
  const versao = s.consultarVersao();
  assert.equal(versao.versaoApp, 'SNAPSHOT-abc');
  assert.equal(versao.ambiente, 'local');
  assert.throws(() => new DadosAbertosAuxiliaresService({
    catalogo: { ...vazio, versaoBaseDados: [] }, classificacoes,
  }).consultarVersao(), /versão de base/i);
});

test('RTC-028 auxiliares: versão da aplicação e da base', async () => {
  const versao = await get(`${BASE}/versao`);
  assert.equal(versao.status, 200);
  const corpo = await versao.json();
  assert.equal(corpo.versaoDb, 'V0078');
  assert.equal(corpo.dataVersaoDb, '2026-12-31 00:00:00');
  assert.equal(corpo.ambiente, 'online');
  assert.equal(typeof corpo.versaoApp, 'string');
  assert.equal(corpo.descricaoVersaoDb.includes('compras governamentais'), true);
});
