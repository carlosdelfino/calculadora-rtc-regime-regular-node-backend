/**
 * Compila os XSD de validação do projeto Java em catálogos JavaScript compactos.
 * Resolve include/import, tipos nomeados e anônimos, extensões e facetas, removendo
 * anotações, para que a validação rode sem leitura de arquivos em runtimes edge.
 * Uso: node scripts/gerar-esquemas-xsd.mjs <raiz-java>
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { analisarXml } from '../src/domain/xml/parser-xml.js';
import { traduzirPadraoXsd } from '../src/domain/xml/regex-xsd.js';

const RAIZ = resolve(process.argv[2] ?? '../../calculadora-rtc-regime-regular-java');
const XSD_DIR = join(RAIZ, 'src/main/resources/xml');
const DESTINO = resolve('src/data/xsd');
const XS = 'http://www.w3.org/2001/XMLSchema';
const TIPOS = ['nfe', 'nfce', 'cte', 'cte-simplificado', 'bpe', 'bpe-tm', 'nf3e', 'nfse'];
const chave = (ns, local) => `{${ns ?? ''}}${local}`;
const filhosXs = (no, ...nomes) => no.filhos.filter(f => f.ns === XS && (!nomes.length || nomes.includes(f.local)));
const attr = (no, nome) => no.atributos.find(a => a.ns === null && a.local === nome)?.valor;
const ocorrencias = no => [Number(attr(no, 'minOccurs') ?? 1), attr(no, 'maxOccurs') === 'unbounded' ? -1 : Number(attr(no, 'maxOccurs') ?? 1)];

/**
 * Carrega o grafo de schemas a partir dos arquivos raiz, como o ClasspathResourceResolver Java.
 * @returns {object[]} Schemas {no, tns, efd} com o targetNamespace efetivo (inclusão camaleão).
 */
function carregar(raizes) {
  const vistos = new Map();
  const visitar = (arquivo, tnsHerdado) => {
    const caminho = normalize(arquivo);
    if (vistos.has(caminho)) return;
    const no = analisarXml(readFileSync(caminho, 'utf8'), { preservarEscopo: true });
    const tns = attr(no, 'targetNamespace') ?? tnsHerdado ?? null;
    // Inclusão camaleão: referências sem prefixo no schema sem targetNamespace assumem o do includente.
    if (!attr(no, 'targetNamespace') && tns && !no.escopo['']) no.escopo[''] = tns;
    vistos.set(caminho, { no, tns, efd: attr(no, 'elementFormDefault') === 'qualified' });
    for (const ref of filhosXs(no, 'include', 'import')) {
      const local = attr(ref, 'schemaLocation');
      if (local) visitar(join(dirname(caminho), local), ref.local === 'include' ? tns : null);
    }
  };
  for (const raiz of raizes) visitar(raiz, null);
  return [...vistos.values()];
}

/** Compila um documento (grupo+nota) em {elementos, tipos} com chaves compartilhadas. */
function compilar(tipo) {
  const schemas = carregar(['grupo.xsd', 'nota.xsd'].map(s => join(XSD_DIR, tipo, s)));
  const globais = { element: new Map(), complexType: new Map(), simpleType: new Map() };
  for (const schema of schemas) for (const def of filhosXs(schema.no, 'element', 'complexType', 'simpleType')) {
    globais[def.local].set(chave(schema.tns, attr(def, 'name')), { def, schema });
  }
  const tipos = {};
  let anonimos = 0;
  const qname = (no, valor) => {
    const [prefixo, local] = valor.includes(':') ? valor.split(':') : ['', valor];
    if (!(prefixo in no.escopo)) throw new Error(`Prefixo não declarado: ${valor}`);
    return chave(no.escopo[prefixo] || null, local);
  };
  const ehBuiltin = k => k.startsWith(`{${XS}}`);
  const tipoNomeado = k => {
    if (ehBuiltin(k) || Object.hasOwn(tipos, k)) return k;
    const simples = globais.simpleType.get(k);
    const complexo = globais.complexType.get(k);
    if (!simples && !complexo) throw new Error(`Tipo não encontrado: ${k}`);
    tipos[k] = null;
    tipos[k] = simples ? simplesDef(simples.def, simples.schema) : complexoDef(complexo.def, complexo.schema);
    return k;
  };
  const anonimo = def => { const k = `#${anonimos += 1}`; tipos[k] = def; return k; };

  function simplesDef(no, schema) {
    const restricao = filhosXs(no, 'restriction')[0];
    if (!restricao) throw new Error(`simpleType sem restriction em ${schema.tns}`);
    const base = attr(restricao, 'base') ? tipoNomeado(qname(restricao, attr(restricao, 'base'))) : tipoNomeado(anonimo(simplesDef(filhosXs(restricao, 'simpleType')[0], schema)));
    const herdado = ehBuiltin(base) ? { b: base, ws: base === `{${XS}}string` ? 'preserve' : 'collapse', f: [] } : tipos[base];
    const passo = {};
    for (const faceta of filhosXs(restricao)) {
      const valor = attr(faceta, 'value');
      if (faceta.local === 'enumeration') (passo.e ??= []).push(valor);
      else if (faceta.local === 'pattern') { (passo.p ??= []).push(traduzirPadraoXsd(valor)); new RegExp(passo.p.at(-1), 'u'); }
      else if (faceta.local === 'whiteSpace') herdado.ws === 'collapse' || (passo.ws = valor);
      else if (['length', 'minLength', 'maxLength'].includes(faceta.local)) passo[faceta.local] = Number(valor);
      else if (faceta.local === 'minInclusive') passo.minInclusive = valor;
      else if (!['annotation', 'simpleType'].includes(faceta.local)) throw new Error(`Faceta não suportada: ${faceta.local}`);
    }
    const ws = passo.ws ?? herdado.ws;
    delete passo.ws;
    return { k: 's', b: herdado.b, ws, f: Object.keys(passo).length ? [...herdado.f, passo] : herdado.f };
  }

  function atributos(no, schema) {
    return filhosXs(no, 'attribute').map(a => {
      const interno = filhosXs(a, 'simpleType')[0];
      const tipoAttr = attr(a, 'type') ? tipoNomeado(qname(a, attr(a, 'type'))) : interno ? anonimo(simplesDef(interno, schema)) : `{${XS}}anySimpleType`;
      return [attr(a, 'name'), tipoAttr, attr(a, 'use') === 'required' ? 1 : 0, attr(a, 'fixed') ?? null];
    });
  }

  function particula(no, schema) {
    const [min, max] = ocorrencias(no);
    if (no.local === 'sequence' || no.local === 'choice') {
      return [no.local === 'sequence' ? 's' : 'c', min, max, filhosXs(no, 'element', 'sequence', 'choice', 'any').map(f => particula(f, schema))];
    }
    if (no.local === 'any') return ['a', min, max, attr(no, 'namespace') ?? '##any', attr(no, 'processContents') ?? 'strict', schema.tns];
    if (attr(no, 'ref')) {
      const k = qname(no, attr(no, 'ref'));
      const global = elementoGlobal(k);
      return ['e', min, max, ...global];
    }
    return ['e', min, max, schema.efd ? schema.tns : null, attr(no, 'name'), ...declaracao(no, schema)];
  }

  function declaracao(no, schema) {
    const interno = filhosXs(no, 'complexType', 'simpleType')[0];
    const tipoEl = attr(no, 'type') ? tipoNomeado(qname(no, attr(no, 'type'))) : interno ? anonimo(interno.local === 'complexType' ? complexoDef(interno, schema) : simplesDef(interno, schema)) : `{${XS}}anyType`;
    const unicos = filhosXs(no, 'unique').map(u => [attr(u, 'name'), attr(filhosXs(u, 'selector')[0], 'xpath'), attr(filhosXs(u, 'field')[0], 'xpath')]);
    return unicos.length ? [tipoEl, unicos] : [tipoEl];
  }

  const cacheGlobal = new Map();
  function elementoGlobal(k) {
    if (!cacheGlobal.has(k)) {
      const global = globais.element.get(k);
      if (!global) throw new Error(`Elemento global não encontrado: ${k}`);
      const [ns, local] = [global.schema.tns, attr(global.def, 'name')];
      cacheGlobal.set(k, [ns, local]);
      cacheGlobal.set(k, [ns, local, ...declaracao(global.def, global.schema)]);
    }
    return cacheGlobal.get(k);
  }

  function complexoDef(no, schema) {
    const misto = attr(no, 'mixed') === 'true' ? 1 : 0;
    const simples = filhosXs(no, 'simpleContent')[0];
    if (simples) {
      const ext = filhosXs(simples, 'extension')[0];
      if (!ext) throw new Error('simpleContent sem extension');
      return { k: 'c', m: 0, sc: tipoNomeado(qname(ext, attr(ext, 'base'))), at: atributos(ext, schema), p: null };
    }
    const complexo = filhosXs(no, 'complexContent')[0];
    if (complexo) {
      const ext = filhosXs(complexo, 'extension')[0];
      if (!ext) throw new Error('complexContent sem extension');
      const base = tipos[tipoNomeado(qname(ext, attr(ext, 'base')))];
      const grupo = filhosXs(ext, 'sequence', 'choice')[0];
      const propria = grupo ? particula(grupo, schema) : null;
      const p = base.p && propria ? ['s', 1, 1, [base.p, propria]] : base.p ?? propria;
      return { k: 'c', m: misto || base.m, at: [...base.at, ...atributos(ext, schema)], p };
    }
    const grupo = filhosXs(no, 'sequence', 'choice', 'any')[0];
    return { k: 'c', m: misto, at: atributos(no, schema), p: grupo ? particula(grupo, schema) : null };
  }

  const raizes = {};
  for (const subtipo of ['grupo', 'nota']) {
    const arquivo = normalize(join(XSD_DIR, tipo, `${subtipo}.xsd`));
    const proprio = carregar([arquivo])[0];
    raizes[subtipo] = filhosXs(proprio.no, 'element').map(e => elementoGlobal(chave(proprio.tns, attr(e, 'name'))));
  }
  const elementos = Object.fromEntries([...globais.element.keys()].map(k => [k, elementoGlobal(k)]));
  return { raizes, elementos, tipos };
}

mkdirSync(DESTINO, { recursive: true });
for (const tipo of TIPOS) {
  const catalogo = compilar(tipo);
  const arquivo = join(DESTINO, `${tipo}.js`);
  writeFileSync(arquivo, `/**
 * Catálogo XSD compilado de ${tipo} (grupo e nota) a partir dos schemas do projeto Java.
 * Não editar: execute scripts/gerar-esquemas-xsd.mjs após atualizar os XSD de origem.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
export default ${JSON.stringify(catalogo)};
`);
  console.log(`${tipo}: ${Object.keys(catalogo.tipos).length} tipos, raízes grupo=${catalogo.raizes.grupo.map(r => r[1])} nota=${catalogo.raizes.nota.map(r => r[1])}`);
}
