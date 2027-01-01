/**
 * Compara o motor de apuração Node com os gabaritos de regressão do projeto Java 1.8.0.
 * Usa as saídas ROC completas de compras governamentais e do lote de 262 itens como
 * vetores diferenciais, ignorando apenas os campos que o próprio Java exclui.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ServiceFactory } from '../src/application/service-factory.js';
import { createApplication } from '../src/http/application.js';

const BASE = new URL('./fixtures/java-calculo/', import.meta.url);
const ler = nome => JSON.parse(readFileSync(new URL(nome, BASE), 'utf8'));
/** Campos voláteis excluídos pelo TesteRegressaoVariosItens Java (CAMPOS_EXCLUIDOS) e o estado de observabilidade. */
const IGNORADOS = new Set(['memoriaCalculo', 'calculoSimulado']);
const numero = v => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);

/**
 * Lista divergências entre a saída Node (números) e o gabarito Java (textos formatados).
 * @returns {string[]} Caminhos divergentes, vazio quando equivalentes.
 */
function divergencias(obtido, esperado, caminho = '', saida = []) {
  if (Array.isArray(esperado)) esperado.forEach((v, i) => divergencias(obtido?.[i], v, `${caminho}[${i}]`, saida));
  else if (esperado && typeof esperado === 'object') {
    for (const chave of new Set([...Object.keys(obtido ?? {}), ...Object.keys(esperado)])) {
      if (!IGNORADOS.has(chave)) divergencias(obtido?.[chave], esperado[chave], `${caminho}.${chave}`, saida);
    }
  } else if (esperado === undefined ? obtido != null : numero(obtido) !== numero(esperado)) {
    saida.push(`${caminho}: node=${JSON.stringify(obtido)} java=${JSON.stringify(esperado)}`);
  }
  return saida;
}

test('RTC-055 paridade Java: seis entes de compras governamentais, regime geral e observabilidade', () => {
  const servico = ServiceFactory.createCalculoTributos();
  const cenarios = readdirSync(new URL('compras-governamentais/', BASE)).filter(f => /^cenario_0[1-6].*_input\.json$/.test(f));
  assert.equal(cenarios.length, 6);
  for (const arquivo of cenarios) {
    const entrada = ler(`compras-governamentais/${arquivo}`);
    for (const [modo, observabilidade] of [['regime_geral', false], ['observabilidade', true]]) {
      const esperado = ler(`compras-governamentais/${arquivo.replace('_input.json', `_output_${modo}.json`)}`);
      const obtido = servico.calcularRegimeGeral(structuredClone(entrada), observabilidade);
      assert.deepEqual(divergencias(obtido, esperado), [], `${arquivo} ${modo}`);
    }
  }
});

test('RTC-055 paridade Java: códigos de ente e de operação inválidos são rejeitados com 4xx', async () => {
  const app = createApplication({ logger: () => {} });
  for (const arquivo of ['cenario_00_tipo_ente_invalido_input.json', 'cenario_00_tipo_operacao_invalido_input.json']) {
    const entrada = ler(`compras-governamentais/${arquivo}`);
    const resposta = await app.fetch(new Request('http://localhost/calculadora/regime-geral', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entrada) }));
    assert.ok(resposta.status >= 400 && resposta.status < 500, arquivo);
    assert.equal((await resposta.json()).error.code, 'INVALID_FIELD', arquivo);
  }
});

test('RTC-055 paridade Java: regressão de 262 itens (2028) idêntica ao gabarito, inclusive totais', () => {
  const entrada = ler('varios-itens-entrada.json');
  const gabarito = ler('varios-itens-gabarito.json');
  const obtido = ServiceFactory.createCalculoTributos().calcularRegimeGeral(entrada);
  assert.equal(obtido.objetos.length, 262);
  assert.deepEqual(divergencias(obtido, gabarito), []);
  const observavel = ServiceFactory.createCalculoTributos().calcularRegimeGeral(ler('varios-itens-entrada.json'), true);
  assert.ok(observavel.objetos.every(o => !o.erros));
  assert.ok(observavel.objetos.some(o => o.tribCalc.IBSCBS && !o.tribCalc.IBSCBS.gIBSCBS), 'CST sem grupo (400/410) emite IBSCBS só com CST e cClassTrib');
});
