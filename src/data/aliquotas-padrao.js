/**
 * Catálogo de alíquotas de referência por tributo e vigência, extraído do Flyway SQL.
 * Origem: B0001 (ALIQUOTA_REFERENCIA) com V0015 (ALIQUOTA_PADRAO vazia) e V0053
 * (remove vigências após 2026 e fecha as de 2026 em 2026-12-31). O estado efetivo
 * do catálogo é portanto restrito ao ano de 2026, como no banco de testes Java.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

/** Códigos de tributo conforme TributoEnum do Java. */
export const tributos = Object.freeze({ IS: 1, CBS: 2, IBS_ESTADUAL: 3, IBS_MUNICIPAL: 4 });

/** Formas de aplicação da alíquota padrão sobre a de referência (FormaAplicacaoEnum). */
export const formasAplicacao = Object.freeze({ ACRESCIMO: 'ACRESCIMO', DECRESCIMO: 'DECRESCIMO', SUBSTITUICAO: 'SUBSTITUICAO' });

/**
 * Linhas de ALIQUOTA_REFERENCIA em vigor (valor em pontos percentuais).
 * @type {Array<{tributo: number, valor: string, inicio: string, fim: string}>}
 */
export const aliquotasReferencia = Object.freeze([
  { tributo: 2, valor: '0.90', inicio: '2026-01-01', fim: '2026-12-31' },
  { tributo: 3, valor: '0.10', inicio: '2026-01-01', fim: '2026-12-31' },
  { tributo: 4, valor: '0.00', inicio: '2026-01-01', fim: '2026-12-31' },
]);

/**
 * Linhas de ALIQUOTA_PADRAO em vigor: nenhuma, pois V0015 removeu os dois
 * registros fictícios (SUBSTITUICAO na UF 43 e ACRESCIMO no município 4314902).
 * A estrutura é mantida para compatibilidade quando o catálogo oficial chegar.
 * @type {Array<{tributo: number, valor: string, formaAplicacao: string, municipio: number|null, uf: number|null, inicio: string, fim: string|null}>}
 */
export const aliquotasPadrao = Object.freeze([]);
