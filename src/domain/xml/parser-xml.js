/**
 * Analisa XML 1.0 com namespaces em uma árvore mínima, sem DTD nem entidades externas.
 * Substitui o parser SAX endurecido do Java (disallow-doctype-decl, sem acesso externo)
 * com código puro, portável para Node, Vercel e Cloudflare Workers.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

/** Profundidade máxima: os leiautes fiscais não passam de 20 níveis; o limite evita estouro de pilha. */
const PROFUNDIDADE_MAXIMA = 256;
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const NOME = /^[A-Za-z_\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD][\w.\-\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C-\u200D\u203F\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]*(:[A-Za-z_\u00C0-\uFFFD][\w.\-\u00B7\u00C0-\uFFFD]*)?/;
const CARACTERE_INVALIDO = /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;
const ENTIDADES = { lt: '<', gt: '>', amp: '&', apos: "'", quot: '"' };

/** Falha de boa formação com posição, no formato das mensagens SAX do Java. */
export class XmlSintaxeError extends Error {
  /**
   * @param {string} mensagem Descrição sem conteúdo do documento.
   * @param {number} linha Linha 1-based.
   * @param {number} coluna Coluna 1-based.
   */
  constructor(mensagem, linha, coluna) {
    super(mensagem);
    this.linha = linha;
    this.coluna = coluna;
  }
}

/**
 * Analisa o documento e resolve namespaces de elementos e atributos.
 * @param {string} texto Documento XML já decodificado (UTF-8).
 * @param {{preservarEscopo?: boolean}} [opcoes] Mantém em cada elemento o mapa prefixo→namespace (usado ao compilar XSD).
 * @returns {{ns: string|null, local: string, atributos: object[], filhos: object[], texto: string, linha: number, coluna: number}} Raiz.
 * @throws {XmlSintaxeError} DOCTYPE, entidade desconhecida, marcação malformada ou namespace não declarado.
 * @example analisarXml('<a xmlns="urn:x"><b>1</b></a>').filhos[0].texto === '1'
 */
export function analisarXml(texto, { preservarEscopo = false } = {}) {
  const fonte = texto.startsWith('\uFEFF') ? texto.slice(1) : texto;
  const invalido = CARACTERE_INVALIDO.exec(fonte);
  let i = 0;
  const inicios = [0];
  for (let k = fonte.indexOf('\n'); k !== -1; k = fonte.indexOf('\n', k + 1)) inicios.push(k + 1);
  const posicao = (indice = i) => {
    let [baixo, alto] = [0, inicios.length - 1];
    while (baixo < alto) {
      const meio = (baixo + alto + 1) >> 1;
      if (inicios[meio] <= indice) baixo = meio; else alto = meio - 1;
    }
    return [baixo + 1, indice - inicios[baixo] + 1];
  };
  const erro = (mensagem, indice = i) => new XmlSintaxeError(mensagem, ...posicao(indice));
  if (invalido) throw erro('Caractere inválido em XML 1.0.', invalido.index);
  const ignorarEspacos = () => { while (i < fonte.length && /[ \t\r\n]/.test(fonte[i])) i += 1; };
  const exigir = (literal, mensagem) => {
    if (!fonte.startsWith(literal, i)) throw erro(mensagem);
    i += literal.length;
  };
  const ate = (literal, mensagem) => {
    const fim = fonte.indexOf(literal, i);
    if (fim === -1) throw erro(mensagem);
    const trecho = fonte.slice(i, fim);
    i = fim + literal.length;
    return trecho;
  };
  const decodificar = (bruto, inicio) => bruto.replace(/&([^;&]*);?/g, (todo, ref, deslocamento) => {
    if (!todo.endsWith(';')) throw erro('Referência de entidade sem ponto e vírgula.', inicio + deslocamento);
    if (Object.hasOwn(ENTIDADES, ref)) return ENTIDADES[ref];
    const numero = /^#x([0-9a-fA-F]{1,6})$/.exec(ref) ?? /^#([0-9]{1,7})$/.exec(ref);
    if (numero) {
      const codigo = Number.parseInt(numero[1], ref[1] === 'x' ? 16 : 10);
      const caractere = codigo <= 0x10ffff ? String.fromCodePoint(codigo) : '\u0000';
      if (CARACTERE_INVALIDO.test(caractere)) throw erro('Referência a caractere inválido.', inicio + deslocamento);
      return caractere;
    }
    throw erro('Entidade não declarada; DTD e entidades externas não são aceitos.', inicio + deslocamento);
  });
  const nome = mensagem => {
    const encontrado = NOME.exec(fonte.slice(i, i + 512));
    if (!encontrado) throw erro(mensagem);
    i += encontrado[0].length;
    return encontrado[0];
  };
  const miscelanea = () => {
    for (;;) {
      ignorarEspacos();
      if (fonte.startsWith('<!--', i)) { i += 4; if (ate('-->', 'Comentário não encerrado.').includes('--')) throw erro('"--" não é permitido em comentário.'); }
      else if (fonte.startsWith('<!DOCTYPE', i) || fonte.startsWith('<!ENTITY', i)) throw erro('DOCTYPE não é permitido.');
      else if (fonte.startsWith('<?', i) && !fonte.startsWith('<?xml ', i) && !fonte.startsWith('<?xml?', i)) { i += 2; ate('?>', 'Instrução de processamento não encerrada.'); }
      else return;
    }
  };
  const resolver = (prefixo, escopo, indice) => {
    if (prefixo === 'xml') return XML_NS;
    if (!(prefixo in escopo)) throw erro(`Prefixo de namespace "${prefixo}" não declarado.`, indice);
    return escopo[prefixo] || null;
  };

  if (fonte.startsWith('<?xml', i)) {
    const declaracao = ate('?>', 'Declaração XML não encerrada.');
    if (!/^<\?xml\s+version\s*=\s*(["'])1\.\d+\1/.test(declaracao)) throw erro('Declaração XML sem versão 1.x.', 0);
    if (/encoding\s*=\s*["'](?!utf-?8["'])/i.test(declaracao)) throw erro('Somente a codificação UTF-8 é aceita.', 0);
  }
  miscelanea();
  if (fonte[i] !== '<') throw erro('Conteúdo antes do elemento raiz.');

  const pilha = [];
  let raiz = null;
  while (i < fonte.length) {
    if (fonte.startsWith('</', i)) {
      const inicio = i;
      i += 2;
      const fechado = nome('Nome inválido na marca de fechamento.');
      ignorarEspacos();
      exigir('>', 'Marca de fechamento malformada.');
      const atual = pilha.pop();
      if (!atual || atual.qname !== fechado) throw erro(`Marca de fechamento "${fechado}" não corresponde à abertura.`, inicio);
      delete atual.qname;
      if (!preservarEscopo) delete atual.escopo;
      if (!pilha.length) { raiz = atual; break; }
    } else if (fonte.startsWith('<!--', i)) {
      i += 4;
      if (ate('-->', 'Comentário não encerrado.').includes('--')) throw erro('"--" não é permitido em comentário.');
    } else if (fonte.startsWith('<![CDATA[', i)) {
      if (!pilha.length) throw erro('CDATA fora do elemento raiz.');
      i += 9;
      pilha.at(-1).texto += ate(']]>', 'Seção CDATA não encerrada.');
    } else if (fonte.startsWith('<!', i)) {
      throw erro('DOCTYPE e declarações de marcação não são permitidos.');
    } else if (fonte.startsWith('<?', i)) {
      i += 2;
      if (/^xml[\s?]/i.test(fonte.slice(i, i + 4))) throw erro('Declaração XML fora do início do documento.');
      ate('?>', 'Instrução de processamento não encerrada.');
    } else if (fonte[i] === '<') {
      const inicio = i;
      i += 1;
      const qname = nome('Nome de elemento inválido.');
      const brutos = [];
      for (;;) {
        const antes = i;
        ignorarEspacos();
        if (fonte[i] === '>' || fonte.startsWith('/>', i)) break;
        if (antes === i) throw erro('Espaço obrigatório entre atributos.');
        const atributo = nome('Nome de atributo inválido.');
        ignorarEspacos();
        exigir('=', 'Atributo sem "=".');
        ignorarEspacos();
        const aspas = fonte[i];
        if (aspas !== '"' && aspas !== "'") throw erro('Valor de atributo sem aspas.');
        i += 1;
        const inicioValor = i;
        const valor = ate(aspas, 'Valor de atributo não encerrado.');
        if (valor.includes('<')) throw erro('"<" não é permitido em valor de atributo.', inicioValor);
        if (brutos.some(([n]) => n === atributo)) throw erro(`Atributo "${atributo}" repetido.`, inicioValor);
        brutos.push([atributo, decodificar(valor, inicioValor).replace(/[\t\n\r]/g, ' ')]);
      }
      const vazio = fonte.startsWith('/>', i);
      i += vazio ? 2 : 1;
      const escopo = Object.create(pilha.at(-1)?.escopo ?? Object.assign(Object.create(null), { '': '' }));
      for (const [atributo, valor] of brutos) {
        if (atributo === 'xmlns') escopo[''] = valor;
        else if (atributo.startsWith('xmlns:')) {
          if (!valor) throw erro('Namespace vazio para prefixo.', inicio);
          escopo[atributo.slice(6)] = valor;
        }
      }
      const [prefixo, local] = qname.includes(':') ? qname.split(':') : ['', qname];
      const [linha, coluna] = posicao(inicio);
      const atributos = brutos.filter(([n]) => n !== 'xmlns' && !n.startsWith('xmlns:')).map(([n, valor]) => {
        const [p, l] = n.includes(':') ? n.split(':') : [null, n];
        return { ns: p ? resolver(p, escopo, inicio) : null, local: l, valor };
      });
      if (new Set(atributos.map(a => `${a.ns}|${a.local}`)).size !== atributos.length) throw erro('Atributo repetido após resolver namespaces.', inicio);
      const elemento = { ns: resolver(prefixo, escopo, inicio), local, atributos, filhos: [], texto: '', linha, coluna, qname, escopo };
      if (pilha.length) pilha.at(-1).filhos.push(elemento);
      else if (raiz) throw erro('Mais de um elemento raiz.', inicio);
      if (pilha.length >= PROFUNDIDADE_MAXIMA) throw erro('Profundidade máxima de elementos excedida.', inicio);
      if (vazio) {
        delete elemento.qname;
        if (!preservarEscopo) delete elemento.escopo;
        if (!pilha.length) { raiz = elemento; break; }
      } else pilha.push(elemento);
    } else {
      const inicio = i;
      const fim = fonte.indexOf('<', i);
      const bruto = fonte.slice(i, fim === -1 ? fonte.length : fim);
      i = fim === -1 ? fonte.length : fim;
      if (bruto.includes(']]>')) throw erro('"]]>" não é permitido em texto.', inicio);
      if (!pilha.length) throw erro('Texto fora do elemento raiz.', inicio);
      pilha.at(-1).texto += decodificar(bruto, inicio);
    }
  }
  if (!raiz || pilha.length) throw erro('Documento incompleto: elemento raiz não encerrado.');
  miscelanea();
  if (i < fonte.length) throw erro('Conteúdo após o elemento raiz.');
  return raiz;
}

