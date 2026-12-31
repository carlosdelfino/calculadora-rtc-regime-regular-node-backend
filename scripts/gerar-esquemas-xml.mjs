/**
 * Gera as árvores de serialização XML a partir das classes JAXB do projeto Java.
 * Lê propOrder, campos, atributos e listas de cada pacote api/model/xml e grava
 * src/data/xml-esquemas.js, evitando transcrição manual de ~6 mil linhas de modelos.
 * Uso: node scripts/gerar-esquemas-xml.mjs <raiz-java>
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RAIZ = resolve(process.argv[2] ?? '../../calculadora-rtc-regime-regular-java');
const MODELOS = join(RAIZ, 'src/main/java/br/gov/serpro/rtc/api/model/xml');
const DESTINO = resolve('src/data/xml-esquemas.js');

/** Pacote JAXB → classe raiz; os demais campos vêm do package-info.java. */
const PACOTES = {
  nfe: ['nfe', 'InfNFe'], nfce: ['nfce', 'InfNFe'], cte: ['cte/normal', 'InfCte'],
  'cte-simplificado': ['cte/simplificado', 'InfCte'], bpe: ['bpe/normal', 'InfBPe'],
  'bpe-tm': ['bpe/tm', 'InfBPe'], nf3e: ['nf3e', 'InfNF3E'],
};

/** Remove comentários e troca as chaves de propOrder por colchetes para não confundir o rastreio de blocos. */
const semComentarios = texto => texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*/gm, '')
  .replace(/propOrder\s*=\s*\{([^}]*)\}/g, 'propOrder = [$1]');

/**
 * Extrai classes (inclusive aninhadas) com propOrder, campos e atributos.
 * @param {string} texto Fonte Java sem comentários.
 * @returns {Map<string, object>} Nome qualificado (Externa.Interna) → descrição.
 */
function classes(texto) {
  const mapa = new Map();
  const pilha = [];
  let inicio = 0;
  let profundidade = 0;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (c === '{') {
      const trecho = texto.slice(inicio, i);
      const declaracao = /\b(class|enum)\s+(\w+)[^;{]*$/.exec(trecho);
      if (declaracao) {
        const nome = pilha.length ? `${pilha.at(-1).nome}.${declaracao[2]}` : declaracao[2];
        const ordem = /propOrder\s*=\s*\[([^\]]*)\]/.exec(trecho);
        const raiz = /@XmlRootElement\(name\s*=\s*"(\w+)"/.exec(trecho);
        const enumValores = [];
        const entrada = { nome, tipo: declaracao[1], profundidade: profundidade + 1, ordem: ordem ? [...ordem[1].matchAll(/"(\w+)"/g)].map(m => m[1]) : [], campos: new Map(), atributos: [], raiz: raiz?.[1], enumValores };
        mapa.set(nome, entrada);
        pilha.push(entrada);
      }
      profundidade += 1;
      inicio = i + 1;
    } else if (c === '}') {
      if (pilha.at(-1)?.profundidade === profundidade) pilha.pop();
      profundidade -= 1;
      inicio = i + 1;
    } else if (c === ';') {
      const atual = pilha.at(-1);
      const trecho = texto.slice(inicio, i);
      if (atual && atual.profundidade === profundidade) {
        const campo = /private\s+([\w.<>]+)\s+(\w+)\s*(=[^;]*)?$/.exec(trecho.trim());
        if (campo && !/\bstatic\b/.test(trecho)) {
          const atributo = /@XmlAttribute\(name\s*=\s*"(\w+)"/.exec(trecho);
          const nomeXml = /@XmlElement\([^)]*name\s*=\s*"(\w+)"/.exec(trecho)?.[1] ?? campo[2];
          const gYearMonth = /@XmlSchemaType\(name\s*=\s*"gYearMonth"/.test(trecho);
          if (atributo) atual.atributos.push(atributo[1]);
          else atual.campos.set(campo[2], { tipo: campo[1], nomeXml, gYearMonth });
        }
      }
      if (atual?.tipo === 'enum') for (const m of trecho.matchAll(/@XmlEnumValue\("([^"]*)"\)/g)) atual.enumValores.push(m[1]);
      inicio = i + 1;
    }
  }
  return mapa;
}

/**
 * Converte a classe JAXB em nó serializável, resolvendo tipos aninhados.
 * Campos List<Object> (refDFeAnt) não têm origem no ROC e são omitidos, como no ModelMapper.
 * @returns {object} Nó {a: atributos, c: [[nome, nó, lista]]} ou folha {f: formato}.
 */
function no(nomeClasse, todas, escopo) {
  const classe = todas.get(nomeClasse);
  if (!classe) throw new Error(`Classe JAXB não resolvida: ${nomeClasse}`);
  if (classe.tipo === 'enum') return { f: 'enum', v: classe.enumValores };
  const filhos = classe.ordem.map(propriedade => {
    const campo = classe.campos.get(propriedade);
    if (!campo) throw new Error(`Campo ${propriedade} ausente em ${nomeClasse}`);
    const lista = /^List<(.+)>$/.exec(campo.tipo);
    const tipo = lista ? lista[1] : campo.tipo;
    if (tipo === 'Object') return null;
    if (['String', 'BigDecimal', 'Integer', 'Long'].includes(tipo)) return [campo.nomeXml, { f: 'texto' }, Boolean(lista)];
    if (tipo === 'XMLGregorianCalendar') return [campo.nomeXml, { f: campo.gYearMonth ? 'gYearMonth' : 'texto' }, Boolean(lista)];
    const candidatos = [tipo, `${nomeClasse}.${tipo}`, ...escopo.map(s => `${s}.${tipo}`)];
    const resolvido = candidatos.find(c => todas.has(c));
    return [campo.nomeXml, no(resolvido ?? tipo, todas, [...escopo, nomeClasse]), Boolean(lista)];
  }).filter(Boolean);
  return { a: classe.atributos, c: filhos };
}

const esquemas = {};
for (const [tipo, [pasta, raiz]] of Object.entries(PACOTES)) {
  const dir = join(MODELOS, pasta);
  const todas = new Map();
  let namespace;
  for (const arquivo of readdirSync(dir).filter(f => f.endsWith('.java'))) {
    const texto = semComentarios(readFileSync(join(dir, arquivo), 'utf8'));
    if (arquivo === 'package-info.java') namespace = /namespace\s*=\s*"([^"]+)"/.exec(texto)[1];
    else for (const [nome, classe] of classes(texto)) todas.set(nome, classe);
  }
  esquemas[tipo] = { raiz: todas.get(raiz).raiz, namespace, arvore: no(raiz, todas, []) };
}

writeFileSync(DESTINO, `/**
 * Árvores de serialização XML geradas das classes JAXB do projeto Java.
 * Não editar manualmente: execute scripts/gerar-esquemas-xml.mjs após mudanças nos modelos.
 * Formato: nó {a: atributos, c: [[elemento, nó, lista]]}; folha {f: texto|gYearMonth|enum, v?}.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
export const ESQUEMAS_XML = Object.freeze(${JSON.stringify(esquemas)});
`);
console.log(`Esquemas gerados: ${Object.keys(esquemas).join(', ')} → ${DESTINO}`);
