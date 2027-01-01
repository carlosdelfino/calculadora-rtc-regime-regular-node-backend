/**
 * Cobre o pipeline de apuração final portado do CalculadoraService +
 * ProcessamentoItemService + CalculoCbsIbsService + CalculoImpostoSeletivoService
 * do Java: POST /calculadora/regime-geral com saída no leiaute ROC.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/http/application.js';
import { Dec } from '../src/domain/calculo/decimal.js';
import { avaliarExpressao, ErroExpressao } from '../src/domain/calculo/expressao.js';
import { CalculoTributosService } from '../src/domain/calculo-tributos.js';

const app = createApplication({ logger: () => {} });
const post = body => app.fetch(new Request('http://localhost/calculadora/regime-geral', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
test('RTC-035 observabilidade: lote misto, ordenação e total parcial', async () => {
  const logs = [];
  const batchApp = createApplication({ logger: entry => logs.push(entry) });
  const response = await batchApp.fetch(new Request('http://localhost/calculadora/observabilidade/regime-geral', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...OBS, itens: [item({ numero: 3 }), item({ numero: 2, cClassTrib: '999999' }), null] }),
  }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.objetos.map(x => x.estadoItem), ['INCONSISTENCIA_ENTRADA', 'CALCULADO', 'INCONSISTENCIA_ENTRADA']);
  assert.equal(result.objetos.find(x => x.nObj === 2).erros[0].pointer, '#/itens/1');
  assert.equal(result.total.tribCalc.IBSCBSTot.vBCIBSCBS, 100);
  assert.equal(logs.find(entry => entry.event === 'calculation.batch-completed').failed, 2);
  assert.ok(!JSON.stringify(logs).includes('999999'));
  assert.ok(result.nest_step);
});

test('RTC-039 observabilidade: códigos REG-001 a REG-006 preservam sucessos e contrato convencional', async () => {
  const vetores = [
    { nbs: '122012000' },
    { ncm: '99999999' },
    { ncm: undefined, nbs: '999999999' },
    { cst: '999' },
    { cClassTrib: '999999' },
    { cst: '200' },
  ];
  const service = new CalculoTributosService();
  for (const [i, alteracoes] of vetores.entries()) {
    const entrada = { ...OBS, itens: [item(), item({ ...alteracoes, numero: 2 })] };
    const result = service.calcularRegimeGeral(entrada, true);
    const falha = result.objetos.find(x => x.nObj === 2);
    assert.equal(falha.erros[0].code, `REG-00${i + 1}`);
    assert.equal(falha.estadoItem, 'INCONSISTENCIA_ENTRADA');
    assert.equal(result.total.tribCalc.IBSCBSTot.vBCIBSCBS, 100);
    assert.ok(falha.erros[0].pointer.startsWith('#/itens/1'), `ponteiro preserva índice original: ${falha.erros[0].pointer}`);
  }
  const response = await post({ ...BASE, itens: [item({ cClassTrib: '999999' })] });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'NOT_FOUND');
});

test('RTC-041 observabilidade: códigos de negócio por item e ponteiros por campo', () => {
  const service = new CalculoTributosService();
  const casos = [
    [{ numero: 2, cst: '000', cClassTrib: '000001', baseCalculo: null }, 'REG-025', '#/itens/1/baseCalculo'],
    [{ numero: 2, cst: '000', cClassTrib: '000001', baseCalculo: '40', impostoSeletivo: { cst: '000', cClassTrib: '000000', baseCalculo: '50' } }, 'REG-027', '#/itens/1/baseCalculo'],
    [{ numero: 2, cst: '000', cClassTrib: '000001', baseCalculo: '100', impostoSeletivo: { cst: '000', cClassTrib: '000000', baseCalculo: '50', impostoInformado: '60' } }, 'REG-026', '#/itens/1/baseCalculo'],
    [{ numero: 2, cst: '000', cClassTrib: '000001', baseCalculo: '100', gComponentesBC: { vProd: '60', vFrete: '20' } }, 'REG-034', '#/itens/1/baseCalculo'],
    [{ numero: 2, cst: '000', cClassTrib: '000001', baseCalculo: '100', aliquotasNominais: { cbs: 9 } }, 'REG-036', '#/itens/1/aliquotasNominais'],
  ];
  for (const [alteracoes, codigo, pointer] of casos) {
    const base = { ...OBS, itens: [item(), item({ ...alteracoes })] };
    const falha = service.calcularRegimeGeral(base, true).objetos.find(x => x.nObj === 2);
    assert.equal(falha.estadoItem, 'INCONSISTENCIA_ENTRADA');
    assert.equal(falha.erros[0].code, codigo, JSON.stringify(falha.erros));
    assert.equal(falha.erros[0].pointer, pointer);
    assert.ok(falha.erros[0].title);
  }
  const nominaisFaltando = service.calcularRegimeGeral({ ...OBS, dhFatoGerador: '2028-06-01T00:00:00', itens: [item(), item({ numero: 2 })] }, true);
  assert.equal(nominaisFaltando.objetos[1].erros[0].code, 'REG-037');
  const isObrigatorio = service.calcularRegimeGeral({ ...OBS, dhFatoGerador: '2028-06-01T00:00:00', itens: [item({ numero: 2, ncm: '24021000', aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })] }, true);
  assert.equal(isObrigatorio.objetos[0].erros[0].code, 'REG-013');
  const isNaoAdmitido = service.calcularRegimeGeral({ ...OBS, tpDoc: 57, dhFatoGerador: '2028-06-01T00:00:00', itens: [item({ numero: 2, ncm: '24021000', impostoSeletivo: { cst: '000', cClassTrib: '000001', baseCalculo: '100' }, aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5, impostoSeletivo: { adValorem: 25 } } })] }, true);
  assert.equal(isNaoAdmitido.objetos[0].erros[0].code, 'REG-032');
  assert.equal(isNaoAdmitido.objetos[0].erros[0].pointer, '#/itens/0/impostoSeletivo');
});

test('RTC-043 observabilidade: estado por categoria e códigos restantes', () => {
  const service = new CalculoTributosService();
  // Java 1.8.0: IS informado sem incidência na NCM não gera mais REG-014; o grupo é validado e ignorado.
  const isIndevido = service.calcularRegimeGeral({ ...OBS, dhFatoGerador: '2028-06-01T00:00:00', itens: [item({ numero: 2, impostoSeletivo: { cst: '000', cClassTrib: '000001', baseCalculo: '100' }, aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })] }, true);
  assert.equal(isIndevido.objetos[0].erros, undefined);
  assert.equal(isIndevido.objetos[0].tribCalc.IS, null);
  const isIndevidoCstInvalido = service.calcularRegimeGeral({ ...OBS, dhFatoGerador: '2028-06-01T00:00:00', itens: [item({ numero: 2, impostoSeletivo: { cst: '999', cClassTrib: '000001', baseCalculo: '100' }, aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })] }, true);
  assert.equal(isIndevidoCstInvalido.objetos[0].erros[0].code, 'REG-004');
  // REG-022: tributação regular informada sem exigência pela classificação.
  const regularIndevido = service.calcularRegimeGeral({ ...OBS, itens: [item({ numero: 2, tributacaoRegular: { cst: '000', cClassTrib: '000001' } })] }, true);
  assert.equal(regularIndevido.objetos[0].erros[0].code, 'REG-022');
  assert.equal(regularIndevido.objetos[0].erros[0].pointer, '#/itens/0/tributacaoRegular');
  // REG-023: validação de negócio sem marcador específico (quantidade ad rem ausente).
  const generica = service.calcularRegimeGeral({ ...OBS, dhFatoGerador: '2028-06-01T00:00:00', itens: [item({ numero: 2, ncm: '24021000',
    impostoSeletivo: { cst: '000', cClassTrib: '000001', baseCalculo: '100', unidade: 'UN' },
    aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5, impostoSeletivo: { adRem: 5 } } })] }, true);
  assert.equal(generica.objetos[0].erros[0].code, 'REG-023');
  // REG-024 é o fallback de CampoInvalidoException por item; neste port os casos
  // equivalentes são absorvidos antes pela validação estrutural (VAL-010).
  // CAL-*: erro técnico catalogado deriva FALHA_TECNICA, não INCONSISTENCIA_ENTRADA.
  const semReferencia = new CalculoTributosService({ catalogos: { aliquotasReferencia: [] } });
  const tecnica = semReferencia.calcularRegimeGeral({ ...OBS, itens: [item(), item({ numero: 2 })] }, true);
  assert.equal(tecnica.objetos[0].estadoItem, 'FALHA_TECNICA');
  assert.equal(tecnica.objetos[0].erros[0].code, 'CAL-001');
  assert.equal(tecnica.objetos[0].erros[0].title, 'Alíquota não encontrada');
  assert.equal(tecnica.objetos[1].estadoItem, 'FALHA_TECNICA');
  assert.equal(tecnica.total, null);
});

test('RTC-045 observabilidade HTTP: erros globais vêm como lista e todo erro tem type', async () => {
  const app = createApplication();
  const req = body => app.fetch(new Request('http://localhost/calculadora/observabilidade/regime-geral', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }));
  // Erro global de negócio (município inexistente) → 422 com lista errors[] no leiaute ErroDetalhe.
  const global = await req({ ...OBS, municipio: 9999999, itens: [item()] });
  assert.equal(global.status, 422);
  const corpo = await global.json();
  assert.ok(Array.isArray(corpo.errors));
  assert.match(corpo.errors[0].code, /^REG-01[89]$/);
  assert.equal(corpo.errors[0].pointer, '#/municipio');
  assert.match(corpo.errors[0].type, /\/calculadora\/observabilidade\/erros\?codigo=REG-01[89]$/);
  // Erro estrutural global (sem id/versao) → 422 com VAL na mesma forma.
  const val = await req({ ...BASE, itens: [item()] });
  assert.equal(val.status, 422);
  assert.equal((await val.json()).errors[0].code.startsWith('VAL-'), true);
  // Erros por item também carregam type no transporte HTTP.
  const lote = await req({ ...OBS, itens: [item(), item({ numero: 2, cClassTrib: '999999' })] });
  assert.equal(lote.status, 200);
  const dados = await lote.json();
  const falha = dados.objetos.find(o => o.nObj === 2);
  assert.equal(falha.erros[0].code, 'REG-005');
  assert.match(falha.erros[0].type, /codigo=REG-005$/);
  // Endpoint convencional preserva o formato de erro HTTP simples.
  const convencional = await createApplication().fetch(new Request('http://localhost/calculadora/regime-geral', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...BASE, municipio: 9999999, itens: [item()] }),
  }));
  assert.equal(convencional.status, 422);
  const convencionalCorpo = await convencional.json();
  assert.equal(convencionalCorpo.error.code, 'BUSINESS_VALIDATION');
  assert.equal(convencionalCorpo.errors, undefined);
});

test('RTC-035 observabilidade: falha técnica é sanitizada e simulação tem estado próprio', () => {
  const service = new CalculoTributosService();
  service.classificacoes = { find() { throw new Error('diagnóstico privado'); } };
  const result = service.calcularRegimeGeral({ ...OBS, itens: [item()] }, true);
  assert.equal(result.objetos[0].estadoItem, 'FALHA_TECNICA');
  assert.equal(result.objetos[0].erros[0].code, 'CAL-999');
  assert.ok(!JSON.stringify(result).includes('diagnóstico privado'));
  const simulado = new CalculoTributosService().calcularRegimeGeral({ ...OBS, dhFatoGerador: '2028-06-01T00:00:00', itens: [item({ aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })] }, true);
  assert.equal(simulado.objetos[0].estadoItem, 'CALCULO_SIMULADO');
});

test('RTC-037 observabilidade: acumula violações VAL e isola cálculo por item', () => {
  const service = new CalculoTributosService();
  const result = service.calcularRegimeGeral({ ...OBS, itens: [
    item({ numero: 1 }),
    { numero: 0, cst: 'AB', cClassTrib: null, baseCalculo: '-5', quantidade: '1.12345', impostoSeletivo: { cst: '0000', baseCalculo: '-1' }, aliquotasNominais: { cbs: -1 } },
    item({ numero: 3 }),
  ] }, true);
  const invalido = result.objetos.find(x => x.erros);
  assert.equal(invalido.estadoItem, 'INCONSISTENCIA_ENTRADA');
  const codigos = invalido.erros.map(e => e.code);
  assert.ok(codigos.includes('VAL-005')); // numero 0 < 1
  assert.ok(codigos.includes('VAL-009')); // cst com letra
  assert.ok(codigos.includes('VAL-004')); // cst tamanho 2
  assert.ok(codigos.includes('VAL-001')); // cClassTrib nulo
  assert.ok(codigos.filter(c => c === 'VAL-013').length >= 2); // baseCalculo e cbs negativos
  assert.ok(codigos.includes('VAL-010')); // quantidade com 5 casas
  assert.ok(invalido.erros.every(e => e.pointer.startsWith('#/itens/1')));
  assert.equal(result.objetos.filter(x => x.tribCalc).length, 2);
  assert.equal(result.total.tribCalc.IBSCBSTot.vBCIBSCBS, 200);
});

test('RTC-037 observabilidade: violações globais VAL interrompem com 422', async () => {
  const service = new CalculoTributosService();
  assert.throws(() => service.calcularRegimeGeral({ ...BASE, itens: [item()] }, true), /erro\(s\)/);
  try { service.calcularRegimeGeral({ municipio: null, itens: [] }, true); assert.fail(); }
  catch (e) {
    const codigos = e.details.map(d => d.code);
    assert.ok(codigos.includes('VAL-001') && codigos.includes('VAL-003'));
  }
});

test('RTC-035 observabilidade: todos inválidos, erro global e método HTTP', async () => {
  const service = new CalculoTributosService();
  assert.equal(service.calcularRegimeGeral({ ...OBS, itens: [item({ cClassTrib: '999999' })] }, true).total, null);
  assert.throws(() => service.calcularRegimeGeral({ ...OBS, uf: 'XX', itens: [item()] }, true));
  const response = await app.fetch(new Request('http://localhost/calculadora/observabilidade/regime-geral'));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST');
});

const BASE = { municipio: 2611606, uf: 'PE', tpDoc: 55, dhFatoGerador: '2026-01-15T10:00:00' };
const OBS = { ...BASE, id: '6194602ea71cbf9431c236de4409d920', versao: '0.0.1' };
const item = extra => ({ numero: 1, ncm: '04011010', cst: '000', cClassTrib: '000001', baseCalculo: '100.00', ...extra });

test('RTC-032 decimal: aritmética exata e políticas BigDecimal', () => {
  assert.equal(Dec.of('0.1').add(Dec.of('0.2')).toString(), '0.3');
  assert.equal(Dec.of('100').multiply(Dec.of('0.009')).toString(), '0.900');
  assert.equal(Dec.of(1).divide(Dec.of(3)).toString(), '0.3333333333333333333333333333333333');
  assert.equal(Dec.of('2.5').setScale(0).toString(), '2'); // HALF_EVEN
  assert.equal(Dec.of('3.5').setScale(0).toString(), '4');
  assert.equal(Dec.of('-2.5').setScale(0).toString(), '-2');
  assert.equal(Dec.of('1.0045').setScale(4).toString(), '1.0045');
  assert.equal(Dec.of(10).divide(4).toString(), '2.5');
  assert.throws(() => Dec.of(1).divide(0), RangeError);
  assert.equal(Dec.of('1').movePointLeft(2).toString(), '0.01');
  assert.equal(Dec.of('0.01').movePointRight(2).toString(), '1');
  assert.equal(Dec.ZERO.divide(7).toString(), '0');
});

test('RTC-032 expressao: parser restrito avalia a gramática do catálogo', () => {
  const v = new Map([['a', Dec.of(10)], ['b', Dec.of(2)]]);
  assert.equal(avaliarExpressao('a*b+a/b', v).toString(), '25');
  assert.equal(avaliarExpressao('a*(1-b/100)', v).toString(), '9.80');
  assert.equal(avaliarExpressao('(a-b)/(a+b)', v).toString(), '0.6666666666666666666666666666666667');
  assert.equal(avaliarExpressao('-a+b', v).toString(), '-8');
  assert.equal(avaliarExpressao('a', v).toString(), '10');
  assert.throws(() => avaliarExpressao('a*c', v), ErroExpressao);
  assert.throws(() => avaliarExpressao('a;', v), ErroExpressao);
  assert.throws(() => avaliarExpressao('', v), ErroExpressao);
  assert.throws(() => avaliarExpressao('process.exit()', v), ErroExpressao);
  assert.throws(() => avaliarExpressao('(a+b', v), ErroExpressao);
});

test('RTC-032 regime-geral: tributação integral CBS+IBS em 2026', async () => {
  const resposta = await post({ ...BASE, itens: [item()] });
  assert.equal(resposta.status, 200);
  const roc = await resposta.json();
  const g = roc.objetos[0].tribCalc.IBSCBS.gIBSCBS;
  assert.equal(g.vBC, 100);
  assert.equal(g.gCBS.pCBS, 0.9);
  assert.equal(g.gCBS.vCBS, 0.9);
  assert.equal(g.gIBSUF.pIBSUF, 0.1);
  assert.equal(g.gIBSUF.vIBSUF, 0.1);
  assert.equal(g.gIBSMun.vIBSMun, 0);
  assert.equal(g.vIBS, 0.1);
  const t = roc.total.tribCalc.IBSCBSTot;
  assert.equal(t.vBCIBSCBS, 100);
  assert.equal(t.gCBS.vCBS, 0.9);
  assert.equal(t.gIBS.vIBS, 0.1);
  assert.equal(roc.objetos[0].calculoSimulado, false);
  assert.ok(roc.objetos[0].tribCalc.IBSCBS.memoriaCalculo.cbs.includes('LC 214/2025'));
  assert.ok(roc.nest_step.length > 0);
});

test('RTC-032 regime-geral: alíquotas nominais marcam calculoSimulado (2028)', async () => {
  const resposta = await post({
    ...BASE, dhFatoGerador: '2028-06-01T00:00:00',
    itens: [item({ aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })],
  });
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  const g = corpo.objetos[0].tribCalc.IBSCBS.gIBSCBS;
  assert.equal(g.gCBS.pCBS, 9);
  assert.equal(g.gCBS.vCBS, 9);
  assert.equal(g.gIBSUF.pIBSUF, 0.5);
  assert.equal(g.gIBSUF.vIBSUF, 0.5);
  assert.equal(g.gIBSMun.vIBSMun, 0.5);
  assert.equal(corpo.objetos[0].calculoSimulado, true);
});

test('RTC-055 regime-geral: alíquotas nominais proibidas até 2027 e obrigatórias a partir de 2028 (Java 1.8.0)', async () => {
  // em 2026 e 2027 o trio não pode ser informado (rejeitado); omitido usa as alíquotas de referência do catálogo
  const informado = await post({ ...BASE, itens: [item({ aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })] });
  assert.equal(informado.status, 422);
  const informado2027 = await post({ ...BASE, dhFatoGerador: '2027-06-01T00:00:00', itens: [item({ aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5 } })] });
  assert.equal(informado2027.status, 422);
  const catalogo2027 = await post({ ...BASE, dhFatoGerador: '2027-06-01T00:00:00', itens: [item()] });
  assert.equal(catalogo2027.status, 200);
  const g2027 = (await catalogo2027.json()).objetos[0].tribCalc.IBSCBS.gIBSCBS;
  assert.deepEqual([g2027.gCBS.pCBS, g2027.gIBSUF.pIBSUF, g2027.gIBSMun.pIBSMun], [10.4, 0.05, 0.05]);
  // a partir de 2028 a omissão é rejeitada para CST do grupo IBS/CBS
  const omitido = await post({ ...BASE, dhFatoGerador: '2028-06-01T00:00:00', itens: [item()] });
  assert.equal(omitido.status, 422);
});

test('RTC-032 regime-geral: rejeições do pipeline Java', async () => {
  const casos = [
    [{ ...BASE, itens: [item({ nbs: '101015100' })] }, 422], // NCM+NBS
    [{ ...BASE, itens: [item({ cClassTrib: '999999' })] }, 404], // classificação inexistente
    [{ ...BASE, itens: [item({ cst: '999' })] }, 404], // CST inexistente
    [{ ...BASE, itens: [item({ baseCalculo: undefined })] }, 422], // BC obrigatória
    [{ ...BASE, itens: [item({ cst: '200' })] }, 422], // CST≠CLTR
    [{ ...BASE, uf: 'XX', itens: [item()] }, 404], // UF inválida
    [{ ...BASE, municipio: 3550308, itens: [item()] }, 422], // município≠UF
    [{ ...BASE, tpDoc: 5, itens: [item()] }, 404], // tpDoc inexistente
    [{ ...BASE, tpDoc: 77, itens: [item()] }, 422], // NF-e ABI sem tratamento (TipoDfeNaoTratado, Java 422)
    [{ ...BASE, itens: [item({ ncm: '00000000' })] }, 200], // NF-e anula NCM zero
    [{ ...BASE, itens: [] }, 400], // sem itens
    [{ municipio: 2611606, itens: [item()] }, 400], // sem data
  ];
  for (const [body, esperado] of casos) {
    const resposta = await post(body);
    assert.equal(resposta.status, esperado, JSON.stringify(await resposta.json()));
  }
});

test('RTC-032 regime-geral: método não permitido', async () => {
  const resposta = await app.fetch(new Request('http://localhost/calculadora/regime-geral', { method: 'GET' }));
  assert.equal(resposta.status, 405);
  assert.equal(resposta.headers.get('allow'), 'POST');
});

test('RTC-033 Imposto Seletivo: ad valorem sobre NCM tributado em 2028', async () => {
  // NCM 24021000 tributado pelo IS a partir de 2027-03 conforme catálogo da homologação; nominais só em 2028.
  const cltrIs = { cst: '000', cClassTrib: '000001' };
  const resposta = await post({
    ...BASE, dhFatoGerador: '2028-06-01T00:00:00',
    itens: [{
      numero: 1, ncm: '24021000', cst: '000', cClassTrib: '000001', baseCalculo: '200.00',
      impostoSeletivo: { ...cltrIs, baseCalculo: '200.00', quantidade: '10', unidade: 'UN' },
      aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5, impostoSeletivo: { adValorem: 25, adRem: 21.3 } },
    }],
  });
  assert.equal(resposta.status, 200, JSON.stringify(await resposta.clone().json()));
  const corpo = await resposta.json();
  const is = corpo.objetos[0].tribCalc.IS;
  assert.equal(is.vBCIS, 200);
  assert.equal(is.pIS, 25);
  // afterMigrate do Java deixa o IS sem valor no catálogo: ad rem nominal (21,3 × 10) soma ao ad valorem nominal 25%
  assert.equal(is.adRemIS, 21.3);
  assert.equal(is.vIS, 263);
  assert.equal(corpo.total.tribCalc.ISTot.vIS, 263);
  const g = corpo.objetos[0].tribCalc.IBSCBS.gIBSCBS;
  // base CBS/IBS = BC informada - IS informado + IS calculado = 200 - 0 + 263 = 463
  assert.equal(g.vBC, 463);
  assert.equal(g.gCBS.vCBS, 41.67);
  // sem ad rem nominal, só o ad valorem nominal incide (ad rem do catálogo é nulo, como no Java)
  const soAdValorem = await post({ ...BASE, dhFatoGerador: '2028-06-01T00:00:00', itens: [{ numero: 1, ncm: '24021000', cst: '000', cClassTrib: '000001', baseCalculo: '200.00', impostoSeletivo: { ...cltrIs, baseCalculo: '200.00', quantidade: '10', unidade: 'UN' }, aliquotasNominais: { cbs: 9, ibsEstadual: 0.5, ibsMunicipal: 0.5, impostoSeletivo: { adValorem: 25 } } }] });
  const isSo = (await soAdValorem.json()).objetos[0].tribCalc.IS;
  assert.deepEqual([isSo.vIS, isSo.adRemIS], [50, null]);
});

test('RTC-033 serviço: injeção de catálogo e interruptores', () => {
  const servico = new CalculoTributosService({ calculoIbsHabilitado: false, memoriaCalculoHabilitada: false });
  const out = servico.calcularRegimeGeral({ ...BASE, itens: [item()] });
  // com calculoIbsHabilitado=false e NCM (não NBS), IBS não é calculado — só CBS
  const g = out.objetos[0].tribCalc.IBSCBS.gIBSCBS;
  assert.equal(g.gCBS.vCBS, 0.9);
  assert.equal(g.gIBSUF, null);
  assert.equal(g.gIBSMun, null);
  assert.equal(out.objetos[0].tribCalc.IBSCBS.memoriaCalculo.cbs, null);
});
