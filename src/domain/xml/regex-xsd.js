/**
 * Traduz expressões regulares de facetas XSD (pattern) para RegExp JavaScript.
 * O dialeto XSD é ancorado, trata ^ e $ como literais e tem escapes próprios
 * (\i, \c, \d Unicode); a tradução preserva essa semântica com a flag u.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

/** Escapes de classe com tradução direta, válidos dentro e fora de colchetes. */
const CLASSES = {
  d: '\\p{Nd}', D: '\\P{Nd}',
  i: 'A-Za-z_:\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD',
  c: '\\-.0-9A-Za-z_:\\u00B7\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u203F\\u2040\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD',
  s: ' \\t\\n\\r',
};
const SIMPLES = { n: '\\n', r: '\\r', t: '\\t' };
const META = new Set(['\\', '|', '.', '-', '^', '?', '*', '+', '{', '}', '(', ')', '[', ']', '$', '/']);

/**
 * Converte o padrão XSD em fonte de RegExp ancorada para uso com a flag u.
 * @param {string} padrao Valor do atributo value de xs:pattern.
 * @returns {string} Fonte ^(?:...)$ compatível com new RegExp(fonte, 'u').
 * @throws {Error} Subtração de classes ou escape não suportado (detectado na geração do catálogo).
 * @example new RegExp(traduzirPadraoXsd('[0-9]{2}'), 'u').test('12') === true
 */
export function traduzirPadraoXsd(padrao) {
  let saida = '';
  let emClasse = false;
  let inicioClasse = false;
  for (let i = 0; i < padrao.length; i += 1) {
    const c = padrao[i];
    if (c === '\\') {
      const e = padrao[i + 1];
      i += 1;
      if (e === 'p' || e === 'P') {
        const fim = padrao.indexOf('}', i);
        const nome = padrao.slice(i + 2, fim);
        if (nome.startsWith('Is')) throw new Error(`Bloco Unicode não suportado: ${nome}`);
        saida += `\\${e}{${nome}}`;
        i = fim;
      } else if (SIMPLES[e]) saida += SIMPLES[e];
      else if (e === 'd' || e === 'D') saida += CLASSES[e];
      else if (e === 's' || e === 'i' || e === 'c') saida += emClasse ? CLASSES[e] : `[${CLASSES[e]}]`;
      else if (!emClasse && (e === 'S' || e === 'I' || e === 'C')) saida += `[^${CLASSES[e.toLowerCase()]}]`;
      // \S do XSD exclui só espaço, tab, LF e CR; o \S do JS exclui também os demais espaços Unicode, devolvidos aqui.
      else if (emClasse && e === 'S') saida += '\\S\\v\\f\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF';
      else if (!emClasse && e === 'w') saida += '[^\\p{P}\\p{Z}\\p{C}]';
      else if (!emClasse && e === 'W') saida += '[\\p{P}\\p{Z}\\p{C}]';
      else if (META.has(e)) saida += e === '-' && !emClasse ? '-' : `\\${e}`;
      else throw new Error(`Escape XSD não suportado: \\${e}`);
      inicioClasse = false;
      continue;
    }
    if (emClasse) {
      if (c === ']' && inicioClasse) { saida += '\\]'; inicioClasse = false; continue; }
      if (c === ']') emClasse = false;
      else if (c === '-' && padrao[i + 1] === '[') throw new Error('Subtração de classes XSD não suportada.');
      else if (c === '[') { saida += '\\['; inicioClasse = false; continue; }
      saida += c;
      inicioClasse = inicioClasse && c === '^';
      continue;
    }
    if (c === '[') { emClasse = true; inicioClasse = true; saida += c; }
    else if (c === '.') saida += '[^\\n\\r]';
    else if (c === '^' || c === '$' || c === '/') saida += `\\${c}`;
    else saida += c;
  }
  return `^(?:${saida})$`;
}
