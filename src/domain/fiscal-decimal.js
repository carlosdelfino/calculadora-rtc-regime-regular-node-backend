/**
 * Centraliza valores decimais exatos e publicação fiscal HALF_EVEN.
 * Compartilha a política numérica sem modificar o contrato dos endpoints legados.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';

const scale = 10n ** 12n;

/**
 * Política numérica de operações puras em unidades de 10^-12 reais.
 * Não guarda estado nem arredonda durante somas e subtrações.
 */
export class FiscalDecimal {
  /**
   * Converte um componente não negativo em unidades inteiras exatas.
   * Limita o custo de parsing e preserva o domínio de entrada do primeiro pacote.
   * @param {string|number} value Valor em reais, até 18 inteiros e 12 decimais.
   * @param {string} field Identificador seguro do campo no contrato.
   * @returns {bigint} Valor em unidades de 10^-12 reais.
   * @throws {ValidationError} Precisão, formato ou representação inseguros.
   */
  static parse(value, field) {
    if (!['string', 'number'].includes(typeof value) || !/^\d{1,18}(\.\d{1,12})?$/.test(String(value))) {
      throw new ValidationError('Valor deve ser decimal não negativo com até 18 dígitos inteiros e 12 decimais.', [{ field }]);
    }
    return FiscalDecimal.units(value, field);
  }

  /**
   * Converte um componente com sinal em unidades exatas.
   * Necessário à NFS-e, cujos campos vServ e dedutores não impõem @PositiveOrZero no Java.
   * @param {string|number} value Valor em reais, opcionalmente negativo.
   * @param {string} field Identificador seguro do campo no contrato.
   * @returns {bigint} Valor em unidades de 10^-12 reais.
   * @throws {ValidationError} Precisão, formato ou representação inseguros.
   */
  static parseSigned(value, field) {
    if (!['string', 'number'].includes(typeof value) || !/^-?\d{1,18}(\.\d{1,12})?$/.test(String(value))) {
      throw new ValidationError('Valor deve ser decimal com até 18 dígitos inteiros e 12 decimais.', [{ field }]);
    }
    return FiscalDecimal.units(value, field);
  }

  /**
   * Multiplica um valor em unidades por um percentual (0–100) preservando 10^-12 reais.
   * Equivale ao multiply+divide do BigDecimal usado na locação, sem arredondamento intermediário.
   * @param {bigint} value Valor em unidades de 10^-12 reais.
   * @param {bigint} percent Percentual em unidades de 10^-12 (100 = integral).
   * @returns {bigint} Produto em unidades de 10^-24 reais, preservando precisão até a publicação.
   */
  static multiply(value, percent) {
    return value * percent / 100n;
  }

  static units(value, field) {
    if (typeof value === 'number' && Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw new ValidationError('Envie valores de alta precisão como string decimal.', [{ field }]);
    }
    const negative = String(value).startsWith('-');
    const digits = String(value).replace('-', '');
    const [integer, fraction = ''] = digits.split('.');
    const units = BigInt(integer) * scale + BigInt(fraction.padEnd(12, '0'));
    return negative ? -units : units;
  }

  /**
   * Formata o valor exato com pelo menos duas casas sem arredondá-lo.
   * Mantém o comportamento público dos cálculos do primeiro pacote.
   * @param {bigint} value Valor em unidades de 10^-12 reais.
   * @returns {string} Decimal exato em reais, inclusive para resultados negativos.
   */
  static format(value) {
    const absolute = value < 0n ? -value : value;
    const fraction = (absolute % scale).toString().padStart(12, '0').replace(/0+$/, '').padEnd(2, '0');
    return `${value < 0n ? '-' : ''}${absolute / scale}.${fraction}`;
  }

  /**
   * Publica duas casas usando HALF_EVEN uma única vez, como no endpoint Java.
   * Aplica o empate ao centavo par e evita a representação de zero negativo.
   * @param {bigint} value Soma exata em unidades da escala informada.
   * @param {bigint} [unitScale] Unidades inteiras por real (padrão 10^12; use 10^24 para produtos percentuais).
   * @returns {string} Valor fiscal em reais com exatamente duas casas.
   */
  static publish(value, unitScale = scale) {
    const cent = unitScale / 100n;
    const absolute = value < 0n ? -value : value;
    let cents = absolute / cent;
    const remainder = absolute % cent;
    if (remainder * 2n > cent || (remainder * 2n === cent && cents % 2n !== 0n)) cents += 1n;
    return `${value < 0n && cents !== 0n ? '-' : ''}${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
  }
}
