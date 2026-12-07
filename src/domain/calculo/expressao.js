/**
 * Avaliador de expressões aritméticas restritas, equivalente ao
 * AvaliadorExpressaoAritmetica (JEXL + BigDecimalArithmetic) do Java.
 * Gramática: números decimais, identificadores, + - * / e parênteses.
 * Não executa código arbitrário — apenas aritmética sobre Dec.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { Dec } from './decimal.js';

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(.))/g;

/**
 * Erro de avaliação de expressão do catálogo (equivalente a
 * ErroAvaliadorExpressaoAritmeticaException — erro interno, HTTP 500).
 */
export class ErroExpressao extends Error {}

/**
 * Avalia uma expressão aritmética do catálogo com variáveis Dec.
 * @param {string} expressao Texto da expressão (ex.: "baseCalculo*aliquotaEfetiva").
 * @param {Map<string, Dec>} variaveis Variáveis disponíveis; ausente equivale a erro.
 * @returns {Dec} Resultado exato; quem chama aplica o arredondamento público.
 * @throws {ErroExpressao} Sintaxe, variável desconhecida ou divisão por zero.
 */
export function avaliarExpressao(expressao, variaveis) {
  const texto = String(expressao ?? '').trim();
  if (!texto) throw new ErroExpressao('Expressão vazia');
  if (variaveis.has(texto)) return variaveis.get(texto);
  const parser = new Parser(texto, variaveis);
  const resultado = parser.expressao();
  parser.fim();
  return resultado;
}

class Parser {
  constructor(texto, variaveis) {
    this.variaveis = variaveis;
    this.tokens = [];
    this.pos = 0;
    let ultimoFim = 0;
    for (const m of texto.matchAll(TOKEN)) {
      ultimoFim = m.index + m[0].length;
      if (m[1]) this.tokens.push({ tipo: 'num', valor: m[1] });
      else if (m[2]) this.tokens.push({ tipo: 'id', valor: m[2] });
      else if ('+-*/()'.includes(m[3])) this.tokens.push({ tipo: 'op', valor: m[3] });
      else throw new ErroExpressao(`Símbolo inválido na expressão: ${m[3]}`);
    }
    if (ultimoFim !== texto.length) throw new ErroExpressao(`Expressão mal formada: ${texto}`);
    if (this.tokens.length === 0) throw new ErroExpressao('Expressão vazia');
  }

  peek() { return this.tokens[this.pos]; }

  aceita(simbolo) {
    const t = this.peek();
    if (t?.tipo === 'op' && t.valor === simbolo) { this.pos += 1; return true; }
    return false;
  }

  expressao() {
    let acc = this.termo();
    while (this.peek()?.tipo === 'op' && '+-'.includes(this.peek().valor)) {
      const op = this.peek().valor;
      this.pos += 1;
      const rhs = this.termo();
      acc = op === '+' ? acc.add(rhs) : acc.subtract(rhs);
    }
    return acc;
  }

  termo() {
    let acc = this.fator();
    while (this.peek()?.tipo === 'op' && '*/'.includes(this.peek().valor)) {
      const op = this.peek().valor;
      this.pos += 1;
      const rhs = this.fator();
      acc = op === '*' ? acc.multiply(rhs) : acc.divide(rhs);
    }
    return acc;
  }

  fator() {
    if (this.aceita('-')) return this.fator().neg();
    if (this.aceita('+')) return this.fator();
    if (this.aceita('(')) {
      const v = this.expressao();
      if (!this.aceita(')')) throw new ErroExpressao('Parêntese não fechado');
      return v;
    }
    const t = this.peek();
    if (t?.tipo === 'num') { this.pos += 1; return Dec.of(t.valor); }
    if (t?.tipo === 'id') {
      this.pos += 1;
      const v = this.variaveis.get(t.valor);
      if (v === undefined) throw new ErroExpressao(`Variável não mapeada: ${t.valor}`);
      return v;
    }
    throw new ErroExpressao('Expressão mal formada');
  }

  fim() {
    if (this.pos !== this.tokens.length) throw new ErroExpressao('Símbolos excedentes na expressão');
  }
}
