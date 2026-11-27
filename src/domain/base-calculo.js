/**
 * Calcula bases de mercadorias com estratégias equivalentes ao BaseCalculoService Java.
 * Usa inteiros escalados para preservar valores fiscais sem dependência de runtime.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { FiscalDecimal } from './fiscal-decimal.js';
export { ValidationError } from './validation-error.js';

const commonAdd = ['valorBem', 'ajusteAcrescimos', 'juros', 'multas', 'encargos', 'outrosTributos', 'demaisImportancias'];
const commonSubtract = ['cosip', 'ipi', 'descontoIncondicional', 'icms', 'iss'];
const pisCofins = ['pis', 'pisImportacao', 'cofins', 'cofinsImportacao'];
const strategies = {
  'cbs-ibs-mercadorias': { inicio: 2026, soma: [...commonAdd, 'frete', 'impostoSeletivo'], subtrai: [...commonSubtract, ...pisCofins] },
  'is-mercadorias': { inicio: 2027, soma: [...commonAdd, 'freteCobrado'], subtrai: [...commonSubtract, 'bonificacao', 'devolucaoVendas'] },
};

/**
 * Serviço de domínio que seleciona a estratégia de base por tipo de mercadoria.
 * Não possui I/O ou estado mutável; a Factory controla sua composição.
 */
export class BaseCalculoService {
  /**
   * Descreve os campos aceitos pelo cálculo selecionado.
   * Compartilha metadados com OpenAPI sem expor estruturas mutáveis internas.
   * @param {string} kind Identificador CBS/IBS ou IS do endpoint.
   * @returns {{inicio: number, campos: string[]}} Vigência inicial e componentes.
   * @throws {ValidationError} Tipo de cálculo inexistente.
   */
  describe(kind) {
    const strategy = strategies[kind];
    if (!strategy) throw new ValidationError('Cálculo não encontrado.', [], 404, 'NOT_FOUND');
    return { inicio: strategy.inicio, campos: [...strategy.soma, ...strategy.subtrai] };
  }

  /**
   * Calcula a soma líquida dos componentes fiscais após validar sua vigência.
   * Mantém a precisão recebida e publica no mínimo duas casas decimais.
   * @param {string} kind Identificador do cálculo de mercadorias.
   * @param {object} input Ano obrigatório e componentes monetários opcionais.
   * @returns {{baseCalculo: string}} Base em reais, sem arredondamento intermediário.
   * @throws {ValidationError} Entrada, vigência ou resultado inválidos.
   * @example service.calculate('is-mercadorias', { anoFatoGerador: 2027, valorBem: '105.00' });
   */
  calculate(kind, input) {
    const definition = this.describe(kind);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Informe um objeto JSON.');
    const invalid = Object.keys(input).filter(key => key !== 'anoFatoGerador' && !definition.campos.includes(key));
    if (invalid.length) throw new ValidationError('Existem campos desconhecidos.', invalid.map(field => ({ field })));
    const year = input.anoFatoGerador;
    if (!Number.isInteger(year) || year < definition.inicio || year > 9999) {
      throw new ValidationError(`O ano do fato gerador deve estar entre ${definition.inicio} e 9999.`, [{ field: 'anoFatoGerador' }]);
    }
    const values = Object.fromEntries(definition.campos.map(field => [field, FiscalDecimal.parse(input[field] === undefined ? '0' : input[field], field)]));
    const expired = [
      ...(year >= 2033 ? ['icms', 'iss'] : []),
      ...(year >= 2027 && kind === 'cbs-ibs-mercadorias' ? pisCofins : []),
    ].filter(field => values[field] !== 0n);
    if (expired.length) throw new ValidationError(`Campos fora de vigência no ano ${year}; PIS/COFINS até 2026 e ICMS/ISS até 2032.`, expired.map(field => ({ field })));
    const strategy = strategies[kind];
    const sum = fields => fields.reduce((total, field) => total + values[field], 0n);
    const result = sum(strategy.soma) - sum(strategy.subtrai);
    if (result < 0n) throw new ValidationError('Base de cálculo não pode ser negativa.');
    return { baseCalculo: FiscalDecimal.format(result) };
  }
}

export const calculationKinds = Object.freeze(Object.keys(strategies));
