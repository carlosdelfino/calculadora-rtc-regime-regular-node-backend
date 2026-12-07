/**
 * Decimal arbitrário (mantissa inteira + escala) equivalente ao BigDecimal do Java.
 * Suporta as operações usadas pelas expressões do TRATAMENTO_TRIBUTARIO:
 * soma, subtração e multiplicação exatas; divisão com MathContext(34, HALF_EVEN);
 * setScale e deslocamento de ponto exatos, conforme ArredondamentoUtils.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

const DIGITOS_CONTEXTO_DIVISAO = 34;

/**
 * Decimal imutável `u × 10^-s`. A mantissa `u` é BigInt sem zeros à direita
 * desnecessários; a igualdade numérica independe da escala.
 */
export class Dec {
  /**
   * @param {bigint} unscaled Mantissa inteira.
   * @param {number} scale Casas decimais implícitas (>=0).
   */
  constructor(unscaled, scale) {
    this.u = unscaled;
    this.s = scale;
    Object.freeze(this);
  }

  /**
   * Converte texto ou número finito para Dec preservando a representação.
   * @param {string|number|bigint|Dec} value Valor de origem.
   * @returns {Dec|null} Decimal ou null quando a entrada é nula.
   */
  static of(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Dec) return value;
    const texto = String(value).trim();
    if (!/^-?\d+(\.\d+)?$/.test(texto)) {
      throw new Error(`Valor decimal inválido: ${value}`);
    }
    const negativo = texto.startsWith('-');
    const [inteiro, fracao = ''] = texto.replace('-', '').split('.');
    const unscaled = BigInt(inteiro + fracao);
    return new Dec(negativo ? -unscaled : unscaled, fracao.length);
  }

  static get ZERO() { return new Dec(0n, 0); }
  static get UM() { return new Dec(1n, 0); }
  static get CEM() { return new Dec(100n, 0); }

  /** @returns {number} -1, 0 ou 1 conforme o sinal da mantissa. */
  signum() { return this.u < 0n ? -1 : this.u > 0n ? 1 : 0; }

  /** Comparação numérica independente de escala. */
  compareTo(outro) {
    const [a, b] = alinhar(this, outro);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  add(outro) {
    const o = Dec.of(outro);
    const [a, b] = alinhar(this, o);
    return new Dec(a + b, Math.max(this.s, o.s));
  }

  subtract(outro) {
    const o = Dec.of(outro);
    const [a, b] = alinhar(this, o);
    return new Dec(a - b, Math.max(this.s, o.s));
  }

  multiply(outro) {
    const o = Dec.of(outro);
    return new Dec(this.u * o.u, this.s + o.s);
  }

  /**
   * Divisão com MathContext(34, HALF_EVEN), como ArredondamentoUtils.dividir.
   * @param {Dec|string|number} divisor Divisor não nulo.
   * @returns {Dec} Quociente com até 34 dígitos significativos.
   */
  divide(divisor) {
    const d = Dec.of(divisor);
    if (d.u === 0n) throw new RangeError('Division by zero');
    if (this.u === 0n) return Dec.ZERO;
    const sinal = this.signum() * d.signum();
    // Fração exata: (A × 10^-a.s) / (B × 10^-d.s) = A×10^d.s / (B×10^a.s)
    let num = (this.u < 0n ? -this.u : this.u);
    let den = (d.u < 0n ? -d.u : d.u);
    if (d.s >= this.s) num *= 10n ** BigInt(d.s - this.s);
    else den *= 10n ** BigInt(this.s - d.s);
    // Uma rodada de ampliação até o quociente ter dígitos suficientes.
    let casas = 60;
    let q = 0n;
    for (;;) {
      const ampliado = num * 10n ** BigInt(casas);
      q = ampliado / den;
      const resto = ampliado % den;
      if (digitos(q) >= DIGITOS_CONTEXTO_DIVISAO) {
        q = arredondarSig(q, resto, den, DIGITOS_CONTEXTO_DIVISAO);
        break;
      }
      casas += 20;
    }
    const resultado = new Dec(sinal < 0 ? -q : q, casas);
    return resultado.stripTrailingZeros();
  }

  /**
   * Arredonda para `novaEscala` casas com HALF_EVEN (setScale do BigDecimal).
   * @param {number} novaEscala Casas decimais de destino.
   * @returns {Dec} Decimal na escala pedida.
   */
  setScale(novaEscala) {
    if (novaEscala === this.s) return this;
    if (novaEscala > this.s) {
      return new Dec(this.u * 10n ** BigInt(novaEscala - this.s), novaEscala);
    }
    const fator = 10n ** BigInt(this.s - novaEscala);
    const negativo = this.u < 0n;
    const absoluto = negativo ? -this.u : this.u;
    let q = absoluto / fator;
    const resto = absoluto % fator;
    if (resto * 2n > fator || (resto * 2n === fator && q % 2n !== 0n)) q += 1n;
    return new Dec(negativo ? -q : q, novaEscala);
  }

  /** movePointLeft(n): equivalente a dividir por 10^n exato. */
  movePointLeft(n) { return new Dec(this.u, this.s + n); }

  /** movePointRight(n): equivalente a multiplicar por 10^n exato. */
  movePointRight(n) {
    if (n <= this.s) return new Dec(this.u, this.s - n);
    return new Dec(this.u * 10n ** BigInt(n - this.s), 0);
  }

  /** Remove zeros à direita da mantissa reduzindo a escala. */
  stripTrailingZeros() {
    if (this.u === 0n) return new Dec(0n, 0);
    let u = this.u;
    let s = this.s;
    while (s > 0 && u % 10n === 0n) { u /= 10n; s -= 1; }
    return new Dec(u, s);
  }

  neg() { return new Dec(-this.u, this.s); }

  /** @returns {string} Notação decimal simples (toPlainString do BigDecimal). */
  toString() {
    const negativo = this.u < 0n;
    const digitos = (negativo ? -this.u : this.u).toString();
    const inteiros = digitos.length > this.s ? digitos.slice(0, -this.s || undefined) : '0';
    const fracao = this.s === 0 ? '' : (digitos.length > this.s ? digitos.slice(-this.s) : digitos.padStart(this.s, '0'));
    return `${negativo ? '-' : ''}${inteiros}${fracao ? `.${fracao}` : ''}`;
  }

  /** @returns {number} Valor como número JS, para serialização JSON do ROC. */
  toNumber() { return Number(this.toString()); }
}

const digitos = bigint => (bigint < 0n ? -bigint : bigint).toString().length;

/**
 * Alinha duas mantissas à maior escala comum.
 * @returns {[bigint, bigint]} Mantissas comparáveis.
 */
function alinhar(a, b) {
  if (a.s === b.s) return [a.u, b.u];
  if (a.s > b.s) return [a.u, b.u * 10n ** BigInt(a.s - b.s)];
  return [a.u * 10n ** BigInt(b.s - a.s), b.u];
}

/**
 * Mantém `n` dígitos significativos com HALF_EVEN a partir do quociente inteiro.
 * @param {bigint} q Quociente inteiro ampliado (não negativo).
 * @param {bigint} resto Resto da divisão que gerou q.
 * @param {bigint} den Denominador original.
 * @param {number} n Dígitos significativos (34 no Java).
 */
function arredondarSig(q, resto, den, n) {
  let casas = digitos(q) - n;
  if (casas <= 0) return q;
  const fator = 10n ** BigInt(casas);
  let ajustado = q / fator;
  let resto2 = q % fator;
  // O resto da divisão original também contribui para a decisão de empate.
  if (resto2 * 2n > fator || (resto2 * 2n === fator && (resto > 0n || ajustado % 2n !== 0n))) {
    ajustado += 1n;
  }
  return ajustado * fator;
}
