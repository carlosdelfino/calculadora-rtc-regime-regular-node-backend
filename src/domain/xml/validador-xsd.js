/**
 * Valida a árvore XML contra um catálogo XSD compilado, como o javax.xml.validation do Java.
 * Cobre sequence, choice, any, extensões, facetas, ID e unique dos leiautes fiscais;
 * usa casamento determinístico, garantido pela regra UPA dos schemas, sem retrocesso.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { Dec } from '../calculo/decimal.js';

const XS = '{http://www.w3.org/2001/XMLSchema}';
const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const NCNAME = /^[A-Za-z_\u00C0-\uFFFD][\w.\-\u00B7\u00C0-\uFFFD]*$/u;
/** Formatos léxicos dos tipos primitivos usados pelos XSD fiscais. */
const LEXICO = {
  string: () => true, anySimpleType: () => true, anyURI: v => !/[\s<>"{}|\\^`]/.test(v) || v === '',
  ID: v => NCNAME.test(v), integer: v => /^[+-]?\d+$/.test(v), decimal: v => /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(v),
  date: v => /^-?\d{4,}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(Z|[+-]\d{2}:\d{2})?$/.test(v),
  gYearMonth: v => /^-?\d{4,}-(0[1-9]|1[0-2])(Z|[+-]\d{2}:\d{2})?$/.test(v),
  base64Binary: v => /^(([A-Za-z0-9+/] ?){4})*(([A-Za-z0-9+/] ?){3}[A-Za-z0-9+/]|([A-Za-z0-9+/] ?){2}[AEIMQUYcgkosw048] ?=|[A-Za-z0-9+/] ?[AQgw] ?= ?=)?$/.test(v),
};
const nomeLocal = chave => chave.slice(chave.indexOf('}') + 1);
const rotulo = no => (no.ns ? `{${no.ns}}${no.local}` : no.local);

/** Violação de schema com posição e código cvc-* das mensagens do Xerces usado pelo Java. */
export class XsdValidacaoError extends Error {
  constructor(codigo, mensagem, no) {
    super(`${codigo}: ${mensagem}`);
    this.codigo = codigo;
    this.linha = no?.linha ?? 1;
    this.coluna = no?.coluna ?? 1;
  }
}

/**
 * Validador sem estado entre chamadas; cada validação cria seu contexto de IDs e padrões.
 * Estratégia Interpreter sobre o catálogo gerado por scripts/gerar-esquemas-xsd.mjs.
 */
export class ValidadorXsd {
  /** @param {{raizes: object, elementos: object, tipos: object}} catalogo Catálogo compilado de um documento. */
  constructor(catalogo) {
    this.catalogo = catalogo;
    this.regex = new Map();
  }

  /**
   * Valida o documento a partir de uma das declarações raiz do subtipo.
   * @param {object} raiz Elemento raiz de analisarXml.
   * @param {'grupo'|'nota'} subtipo Conjunto de raízes (grupo.xsd ou nota.xsd).
   * @returns {true} Quando o documento é válido.
   * @throws {XsdValidacaoError} Primeira violação, como o Validator do Java.
   */
  validar(raiz, subtipo) {
    const declaracao = this.catalogo.raizes[subtipo].find(([ns, local]) => ns === raiz.ns && local === raiz.local);
    if (!declaracao) throw new XsdValidacaoError('cvc-elt.1.a', `Não é possível encontrar a declaração do elemento '${raiz.local}'.`, raiz);
    const ids = new Set();
    this.#elemento(raiz, declaracao, ids);
    return true;
  }

  #elemento(no, [, , chaveTipo, unicos], ids) {
    const tipo = this.#tipo(chaveTipo);
    if (no.atributos.some(a => a.ns === XSI && a.local === 'type')) throw new XsdValidacaoError('cvc-elt.4', `xsi:type não é suportado em '${no.local}'.`, no);
    if (!tipo) { this.#atributos(no, [], ids, true); for (const filho of no.filhos) this.#lax(filho, ids); return; }
    if (tipo.k === 's') {
      if (no.filhos.length) throw new XsdValidacaoError('cvc-type.3.1.2', `O elemento '${no.local}' é de tipo simples e não pode ter elementos filhos.`, no.filhos[0]);
      this.#atributos(no, [], ids);
      this.#simples(tipo, no.texto, no, `elemento '${no.local}'`, ids);
    } else {
      this.#atributos(no, tipo.at, ids);
      if (tipo.sc) {
        if (no.filhos.length) throw new XsdValidacaoError('cvc-type.3.1.2', `O elemento '${no.local}' tem conteúdo simples e não pode ter elementos filhos.`, no.filhos[0]);
        this.#simples(this.#tipo(tipo.sc) ?? { b: tipo.sc, ws: 'collapse', f: [] }, no.texto, no, `elemento '${no.local}'`, ids);
      } else {
        if (!tipo.m && no.texto.trim()) throw new XsdValidacaoError('cvc-complex-type.2.3', `O elemento '${no.local}' não pode ter texto, apenas elementos filhos.`, no);
        if (!tipo.p) {
          if (no.filhos.length) throw new XsdValidacaoError('cvc-complex-type.2.1', `O elemento '${no.local}' deve ser vazio.`, no.filhos[0]);
        } else {
          const atribuicoes = [];
          const fim = this.#particula(tipo.p, no.filhos, 0, atribuicoes, no);
          if (fim < no.filhos.length) {
            throw new XsdValidacaoError('cvc-complex-type.2.4.a', `Conteúdo inválido a partir do elemento '${no.filhos[fim].local}'. ${this.#esperados(tipo.p, no.filhos, fim)}`, no.filhos[fim]);
          }
          for (const [filho, declaracao] of atribuicoes) {
            if (declaracao[0] === 'a') this.#coringa(filho, declaracao, ids);
            else this.#elemento(filho, declaracao.slice(3), ids);
          }
        }
      }
    }
    for (const [nome, seletor, campo] of unicos ?? []) this.#unico(no, nome, seletor, campo);
  }

  #tipo(chave) {
    if (chave === `${XS}anyType`) return null;
    if (chave.startsWith(XS)) return { k: 's', b: chave, ws: chave === `${XS}string` ? 'preserve' : 'collapse', f: [] };
    return this.catalogo.tipos[chave];
  }

  #atributos(no, declarados, ids, livre = false) {
    for (const atributo of no.atributos) {
      if (atributo.ns === XSI) continue;
      const declaracao = atributo.ns === null && declarados.find(([nome]) => nome === atributo.local);
      if (!declaracao) {
        if (livre) continue;
        throw new XsdValidacaoError('cvc-complex-type.3.2.2', `O atributo '${atributo.local}' não é permitido no elemento '${no.local}'.`, no);
      }
      const [, tipo, , fixo] = declaracao;
      const valor = this.#simples(this.#tipo(tipo), atributo.valor, no, `atributo '${atributo.local}' do elemento '${no.local}'`, ids);
      if (fixo !== null && valor !== fixo) throw new XsdValidacaoError('cvc-attribute.4', `O atributo '${atributo.local}' do elemento '${no.local}' deve ter o valor fixo '${fixo}'.`, no);
    }
    for (const [nome, , obrigatorio] of declarados) {
      if (obrigatorio && !no.atributos.some(a => a.ns === null && a.local === nome)) {
        throw new XsdValidacaoError('cvc-complex-type.4', `O atributo '${nome}' deve aparecer no elemento '${no.local}'.`, no);
      }
    }
  }

  /** Aplica whiteSpace, léxico do primitivo e facetas (padrões OR no passo, passos em AND). */
  #simples(tipo, bruto, no, alvo, ids) {
    const valor = tipo.ws === 'collapse' ? bruto.replace(/[\t\n\r ]+/g, ' ').trim() : tipo.ws === 'replace' ? bruto.replace(/[\t\n\r]/g, ' ') : bruto;
    const primitivo = nomeLocal(tipo.b);
    const lexico = LEXICO[primitivo];
    if (!lexico) throw new XsdValidacaoError('cvc-datatype-valid.1', `Tipo primitivo não suportado (${primitivo}) no ${alvo}.`, no);
    if (!lexico(valor)) throw new XsdValidacaoError('cvc-datatype-valid.1.2.1', `O valor do ${alvo} não é válido para o tipo '${primitivo}'.`, no);
    const tamanho = primitivo === 'base64Binary' ? Math.floor(valor.replace(/[ =]/g, '').length * 3 / 4) : [...valor].length;
    for (const passo of tipo.f) {
      if (passo.e && !passo.e.includes(valor)) throw new XsdValidacaoError('cvc-enumeration-valid', `O valor do ${alvo} não pertence à enumeração permitida.`, no);
      if (passo.p && !passo.p.some(fonte => this.#padrao(fonte).test(valor))) throw new XsdValidacaoError('cvc-pattern-valid', `O valor do ${alvo} não atende ao padrão do tipo.`, no);
      if (passo.length !== undefined && tamanho !== passo.length) throw new XsdValidacaoError('cvc-length-valid', `O ${alvo} deve ter tamanho ${passo.length}.`, no);
      if (passo.minLength !== undefined && tamanho < passo.minLength) throw new XsdValidacaoError('cvc-minLength-valid', `O ${alvo} deve ter tamanho mínimo ${passo.minLength}.`, no);
      if (passo.maxLength !== undefined && tamanho > passo.maxLength) throw new XsdValidacaoError('cvc-maxLength-valid', `O ${alvo} deve ter tamanho máximo ${passo.maxLength}.`, no);
      if (passo.minInclusive !== undefined && !this.#minimo(primitivo, valor, passo.minInclusive)) throw new XsdValidacaoError('cvc-minInclusive-valid', `O ${alvo} deve ser maior ou igual a '${passo.minInclusive}'.`, no);
    }
    if (primitivo === 'ID') {
      if (ids.has(valor)) throw new XsdValidacaoError('cvc-id.2', `O identificador do ${alvo} já foi usado no documento.`, no);
      ids.add(valor);
    }
    return valor;
  }

  #minimo(primitivo, valor, limite) {
    if (primitivo === 'integer' || primitivo === 'decimal') return Dec.of(valor.replace(/^\+/, '')).compareTo(Dec.of(limite)) >= 0;
    const ordenavel = v => v.replace(/(Z|[+-]\d{2}:\d{2})$/, '');
    return ordenavel(valor) >= ordenavel(limite);
  }

  #padrao(fonte) {
    if (!this.regex.has(fonte)) this.regex.set(fonte, new RegExp(fonte, 'u'));
    return this.regex.get(fonte);
  }

  #casa(particula, no) {
    if (particula[0] === 'e') return particula[3] === no.ns && particula[4] === no.local;
    if (particula[0] === 'a') return this.#nsPermitido(particula, no.ns);
    return this.#primeiros(particula).some(p => this.#casa(p, no));
  }

  #nsPermitido([, , , restricao, , tns], ns) {
    if (restricao === '##any') return true;
    if (restricao === '##other') return ns !== null && ns !== tns;
    return restricao.split(/\s+/).some(r => (r === '##targetNamespace' ? tns : r === '##local' ? null : r) === ns);
  }

  #primeiros(particula) {
    if (particula[0] === 'e' || particula[0] === 'a') return [particula];
    if (particula[0] === 'c') return particula[3].flatMap(p => this.#primeiros(p));
    const resultado = [];
    for (const p of particula[3]) {
      resultado.push(...this.#primeiros(p));
      if (!this.#anulavel(p)) break;
    }
    return resultado;
  }

  #anulavel(particula) {
    if (particula[1] === 0) return true;
    if (particula[0] === 'e' || particula[0] === 'a') return false;
    return particula[0] === 's' ? particula[3].every(p => this.#anulavel(p)) : particula[3].some(p => this.#anulavel(p));
  }

  /**
   * Consome os filhos a partir de i segundo a partícula e suas ocorrências.
   * @returns {number} Índice do primeiro filho não consumido.
   */
  #particula(particula, filhos, i, atribuicoes, pai) {
    const [tipo, min, max] = particula;
    let repeticoes = 0;
    while (max === -1 || repeticoes < max) {
      if (i >= filhos.length || !this.#casa(particula, filhos[i])) break;
      let proximo;
      if (tipo === 'e' || tipo === 'a') { atribuicoes.push([filhos[i], particula]); proximo = i + 1; }
      else proximo = this.#grupo(particula, filhos, i, atribuicoes, pai);
      if (proximo === i) break;
      i = proximo;
      repeticoes += 1;
    }
    if (repeticoes < min) {
      // Sequência: percorrer o grupo produz o erro do primeiro filho obrigatório ausente, ou aceita conteúdo opcional.
      if (tipo === 's') return this.#grupo(particula, filhos, i, atribuicoes, pai);
      if (tipo === 'c' && particula[3].some(p => this.#anulavel(p))) return i;
      const codigo = i < filhos.length ? 'cvc-complex-type.2.4.a' : 'cvc-complex-type.2.4.b';
      const onde = i < filhos.length ? `Conteúdo inválido a partir do elemento '${filhos[i].local}'.` : `O conteúdo do elemento '${pai.local}' está incompleto.`;
      throw new XsdValidacaoError(codigo, `${onde} ${this.#esperados(particula, filhos, i)}`, filhos[i] ?? pai);
    }
    return i;
  }

  #grupo(particula, filhos, i, atribuicoes, pai) {
    if (particula[0] === 's') {
      for (const p of particula[3]) i = this.#particula(p, filhos, i, atribuicoes, pai);
      return i;
    }
    const ramo = particula[3].find(p => i < filhos.length && this.#casa(p, filhos[i]));
    return ramo ? this.#particula(ramo, filhos, i, atribuicoes, pai) : i;
  }

  #esperados(particula, filhos, i) {
    const nomes = [...new Set(this.#primeiros(particula).map(p => (p[0] === 'e' ? `'${p[4]}'` : 'qualquer elemento permitido')))];
    return nomes.length ? `Esperado um de: ${nomes.join(', ')}.` : 'Nenhum elemento é esperado aqui.';
  }

  /** xs:any: skip aceita tudo; lax valida se houver declaração global; strict exige declaração. */
  #coringa(no, [, , , , modo], ids) {
    if (modo === 'skip') return;
    const declaracao = this.catalogo.elementos[`{${no.ns ?? ''}}${no.local}`];
    if (declaracao) this.#elemento(no, declaracao, ids);
    else if (modo === 'strict') throw new XsdValidacaoError('cvc-complex-type.2.4.c', `Não há declaração para o elemento '${rotulo(no)}' exigida pelo curinga estrito.`, no);
    else for (const filho of no.filhos) this.#lax(filho, ids);
  }

  #lax(no, ids) {
    const declaracao = this.catalogo.elementos[`{${no.ns ?? ''}}${no.local}`];
    if (declaracao) this.#elemento(no, declaracao, ids);
    else for (const filho of no.filhos) this.#lax(filho, ids);
  }

  /** xs:unique com seletor de passos curinga (ponto, asterisco) e campo @atributo, os únicos usados nos leiautes. */
  #unico(no, nome, seletor, campo) {
    const passos = seletor.split('/').filter(p => p !== '.');
    if (!passos.every(p => p === '*') || !campo.startsWith('@')) throw new XsdValidacaoError('cvc-identity-constraint', `Restrição '${nome}' com caminho não suportado.`, no);
    let selecionados = [no];
    for (let k = 0; k < passos.length; k += 1) selecionados = selecionados.flatMap(s => s.filhos);
    const vistos = new Set();
    for (const s of selecionados) {
      const valor = s.atributos.find(a => a.ns === null && a.local === campo.slice(1))?.valor;
      if (valor === undefined) continue;
      if (vistos.has(valor)) throw new XsdValidacaoError('cvc-identity-constraint.4.1', `Valor duplicado para a restrição de unicidade '${nome}' no elemento '${no.local}'.`, s);
      vistos.add(valor);
    }
  }
}
