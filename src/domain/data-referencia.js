/**
 * Valida datas de referência e vigências dos catálogos de dados abertos.
 * Centraliza a regra para que todos os serviços de consulta rejeitem as mesmas
 * entradas e comparem vigências como as queries BETWEEN/COALESCE do Java.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Valida uma data ISO AAAA-MM-DD real (dia/mês coerentes com o calendário).
 * @param {string} valor Data textual informada pelo cliente.
 * @param {string} field Identificador seguro do parâmetro no contrato.
 * @returns {string} A mesma data, pronta para comparação lexical de vigência.
 * @throws {ValidationError} Formato inválido ou data inexistente (422).
 */
export function dataReferencia(valor, field = 'data') {
  if (typeof valor !== 'string' || !DATA_ISO.test(valor) || Number.isNaN(Date.parse(`${valor}T00:00:00Z`)) || new Date(`${valor}T00:00:00Z`).toISOString().slice(0, 10) !== valor) {
    throw new ValidationError('Informe a data no formato AAAA-MM-DD.', [{ field }]);
  }
  return valor;
}

/**
 * Indica se um intervalo de vigência inclusivo contém a data.
 * @param {string} inicio Início AAAA-MM-DD.
 * @param {string|null} fim Fim AAAA-MM-DD ou null para vigência aberta.
 * @param {string} data Data já validada.
 * @returns {boolean} Verdadeiro quando inicio ≤ data ≤ fim.
 */
export const vigente = (inicio, fim, data) => inicio <= data && (fim === null || fim >= data);
