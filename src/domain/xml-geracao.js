/**
 * Serializa o ROC nos grupos tributários XML dos sete documentos do XmlService Java.
 * Cada estratégia porta um *XmlService (NfeXmlService, CteXmlService...) e a árvore
 * JAXB gerada em data/xml-esquemas.js fixa elementos, ordem, atributos e namespace.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { Dec } from './calculo/decimal.js';
import { ESQUEMAS_XML } from '../data/xml-esquemas.js';

/** Recuo do JAXB_FORMATTED_OUTPUT observado nos XMLs de referência do Java. */
const RECUO = '  ';
/** Limite por campo escalar: os maiores tipos fiscais têm 20 posições; 128 protege a resposta. */
const MAX_ESCALAR = 128;
const XML_1_0_INVALIDO = /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;

const falha = (field, message) => new ValidationError(message, [{ field }], 422, 'INVALID_ROC');
const objeto = valor => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const escapar = (texto, atributo = false) => {
  const base = texto.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return atributo ? base.replaceAll('"', '&quot;') : base;
};

/**
 * Formata números JSON como os serializers do ROC Java (TDec1302, TDec0302_04, TDec1104OpRTC).
 * O ROC do Java trafega esses campos já formatados como texto; o do Node usa números,
 * então a formatação pelo nome do campo reproduz o XML que o Java geraria do mesmo ROC.
 * Textos são mantidos como recebidos, como o BigDecimal.toString do ModelMapper.
 * @param {string} nome Elemento XML.
 * @param {string|number} valor Valor escalar.
 * @returns {string} Texto do elemento.
 */
function formatar(nome, valor) {
  if (typeof valor !== 'number') return valor;
  const decimal = Dec.of(String(valor));
  if (/^v[A-Z]/.test(nome)) return decimal.setScale(2).toString();
  if (nome === 'qTrib') return decimal.stripTrailingZeros().s === 0 ? decimal.setScale(0).toString() : decimal.setScale(4).toString();
  if (/^(p[A-Z]|adRem|qBCMono)/.test(nome)) return aliquota(decimal);
  return String(valor);
}

/** ArredondamentoUtils.formatarAliquota: HALF_EVEN em 4 casas, sem zeros à direita, mínimo de 2. */
function aliquota(decimal) {
  const reduzido = decimal.setScale(4).stripTrailingZeros();
  return reduzido.setScale(Math.max(2, reduzido.s)).toString();
}

/**
 * Valida e converte uma folha, conforme o formato da árvore JAXB.
 * @throws {ValidationError} Tipo, tamanho, caractere ou formato incompatível.
 */
function folha(no, nome, valor, field) {
  if (!['string', 'number'].includes(typeof valor) || (typeof valor === 'number' && !/^-?\d+(\.\d+)?$/.test(String(valor)))) {
    throw falha(field, 'O campo XML deve ser texto ou número decimal finito, sem notação exponencial.');
  }
  const texto = formatar(nome, valor);
  if (texto.length > MAX_ESCALAR || XML_1_0_INVALIDO.test(texto)) throw falha(field, 'O campo contém tamanho ou caracteres incompatíveis com XML 1.0.');
  if (no.f === 'gYearMonth' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(texto)) throw falha(field, 'Informe a competência no formato AAAA-MM.');
  if (no.f === 'enum' && !no.v.includes(texto)) throw falha(field, `Valor permitido: ${no.v.join(', ')}.`);
  return escapar(texto);
}

/**
 * Serializa um nó complexo com recuo JAXB, ignorando campos fora do modelo (ModelMapper).
 * @returns {string} Linhas XML do elemento, ou vazio quando o valor é nulo.
 */
function elemento(nome, no, valor, nivel, field) {
  if (valor == null) return '';
  const recuo = RECUO.repeat(nivel);
  if (no.f) return `${recuo}<${nome}>${folha(no, nome, valor, field)}</${nome}>\n`;
  if (!objeto(valor)) throw falha(field, 'Informe um objeto para o grupo XML.');
  const atributos = no.a.filter(a => valor[a] != null).map(a => {
    if (!['string', 'number'].includes(typeof valor[a])) throw falha(`${field}.${a}`, 'O atributo XML deve ser texto ou número.');
    const texto = String(valor[a]);
    if (texto.length > MAX_ESCALAR || XML_1_0_INVALIDO.test(texto)) throw falha(`${field}.${a}`, 'O atributo contém tamanho ou caracteres incompatíveis com XML 1.0.');
    return ` ${a}="${escapar(texto, true)}"`;
  }).join('');
  const filhos = no.c.map(([filho, noFilho, lista]) => {
    const conteudo = valor[filho];
    if (!lista) return elemento(filho, noFilho, conteudo, nivel + 1, `${field}.${filho}`);
    if (conteudo == null) return '';
    if (!Array.isArray(conteudo)) throw falha(`${field}.${filho}`, 'Informe uma lista para o grupo XML.');
    return conteudo.map((item, i) => elemento(filho, noFilho, item, nivel + 1, `${field}.${filho}.${i}`)).join('');
  }).join('');
  return filhos ? `${recuo}<${nome}${atributos}>\n${filhos}${recuo}</${nome}>\n` : `${recuo}<${nome}${atributos}/>\n`;
}

/**
 * Valida o redutor e os códigos de compra governamental como os conversores do ModelMapper Java.
 * @returns {object|null} Grupo ide com pRedutor formatado (formatarAliquota), ou null sem compra.
 */
function ide(roc) {
  const compra = roc.oper?.gCompraGov;
  if (compra == null) return null;
  if (!objeto(compra)) throw falha('oper.gCompraGov', 'Informe um objeto para compra governamental.');
  const governamental = { ...compra };
  for (const [campo, maximo] of [['tpEnteGov', 6], ['tpOperGov', 5]]) {
    const valor = governamental[campo];
    if (valor != null && (!Number.isInteger(valor) || valor < 1 || valor > maximo)) throw falha(`oper.gCompraGov.${campo}`, 'Informe um código governamental válido.');
  }
  if (governamental.pRedutor != null) {
    const texto = String(governamental.pRedutor);
    if (!['string', 'number'].includes(typeof governamental.pRedutor) || !/^\d{1,3}(\.\d{1,20})?$/.test(texto) || Dec.of(texto).compareTo(Dec.CEM) > 0) {
      throw falha('oper.gCompraGov.pRedutor', 'Informe um percentual decimal entre 0 e 100.');
    }
    governamental.pRedutor = aliquota(Dec.of(texto));
  }
  return { gCompraGov: governamental };
}

const ibscbs = (objetoRoc, i) => {
  const grupo = objetoRoc?.tribCalc?.IBSCBS;
  if (!objeto(grupo) || grupo.CST == null || grupo.cClassTrib == null) throw falha(`objetos.${i}.tribCalc.IBSCBS`, 'Informe IBS/CBS com CST e cClassTrib no item ROC.');
  return grupo;
};
const numero = (objetoRoc, i) => {
  if (objetoRoc?.nObj == null) throw falha(`objetos.${i}.nObj`, 'Informe nObj do item ROC.');
  return objetoRoc.nObj;
};
const total = roc => {
  if (!objeto(roc.total?.tribCalc)) throw falha('total.tribCalc', 'Total do ROC não informado.');
  return roc.total.tribCalc;
};
const itens = (roc, unico) => {
  if (!Array.isArray(roc.objetos) || roc.objetos.length === 0 || (unico && roc.objetos.length > 1)) {
    throw falha('objetos', unico ? 'ROC deve conter exatamente um item para este documento.' : 'ROC deve conter ao menos um item.');
  }
  return roc.objetos;
};

/** Estratégias por mnemonico, uma por *XmlService Java (convert/objetoToDet/operToIde). */
const ESTRATEGIAS = {
  nfe: roc => ({ ide: ide(roc), det: itens(roc, false).map((o, i) => ({ nItem: numero(o, i), imposto: { ...o.tribCalc, IBSCBS: ibscbs(o, i) } })), total: total(roc) }),
  nfce: roc => ({ det: itens(roc, false).map((o, i) => ({ nItem: numero(o, i), imposto: { ...o.tribCalc, IBSCBS: ibscbs(o, i) } })), total: total(roc) }),
  cte: roc => ({ ide: ide(roc), imp: { IBSCBS: ibscbs(itens(roc, true)[0], 0) } }),
  'cte-simplificado': roc => ({ ide: ide(roc), imp: { IBSCBS: ibscbs(itens(roc, true)[0], 0) } }),
  bpe: roc => ({ ide: ide(roc), imp: { IBSCBS: ibscbs(itens(roc, true)[0], 0) } }),
  'bpe-tm': roc => {
    const [o] = itens(roc, true);
    return { ide: ide(roc), detBPeTM: [{ det: [{ nViagem: numero(o, 0), imp: { ...o.tribCalc, IBSCBS: ibscbs(o, 0) } }] }], total: total(roc) };
  },
  nf3e: roc => ({ ide: ide(roc), NFdet: [{ det: itens(roc, false).map((o, i) => ({ nItem: numero(o, i), detItem: { imposto: { ...o.tribCalc, IBSCBS: ibscbs(o, i) } } })) }], total: total(roc) }),
};

/**
 * Serviço de domínio sem estado, composto pela ServiceFactory (Strategy por documento).
 * Porta XmlService.gerarXml e os sete serializadores, sem JAXB, I/O ou runtime de servidor.
 */
export class XmlGeracaoService {
  /** @returns {string[]} Mnemonicos com geração portada, na ordem do TipoDocumento Java. */
  tipos() {
    return Object.keys(ESTRATEGIAS);
  }

  /**
   * Converte o ROC no grupo tributário XML do documento, sem recalcular valores.
   * @param {object} roc ROC (oper, objetos, total) como o retornado por /calculadora/regime-geral.
   * @param {string} tipo Mnemonico do TipoDocumento, sem diferenciar maiúsculas (nfe, nfce, cte...).
   * @returns {{tipo: string, xml: string}} Mnemonico canônico e XML com recuo JAXB, sem quebra final.
   * @throws {ValidationError} 422 XML_TYPE_NOT_SUPPORTED ou INVALID_ROC.
   * @example new XmlGeracaoService().gerar(roc, 'nfe').xml.startsWith('<?xml')
   */
  gerar(roc, tipo) {
    const canonico = typeof tipo === 'string' ? tipo.trim().toLowerCase() : '';
    const estrategia = Object.hasOwn(ESTRATEGIAS, canonico) ? ESTRATEGIAS[canonico] : null;
    if (!estrategia) {
      throw new ValidationError(`Tipo de documento sem geração XML: informe ${this.tipos().join(', ')}.`, [{ field: 'tipo' }], 422, 'XML_TYPE_NOT_SUPPORTED');
    }
    if (!objeto(roc)) throw falha('roc', 'Informe um objeto ROC.');
    const { raiz, namespace, arvore } = ESQUEMAS_XML[canonico];
    const corpo = elemento(raiz, arvore, estrategia(roc), 0, '').replace(`<${raiz}`, `<${raiz} xmlns="${namespace}"`);
    return { tipo: canonico, xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${corpo.trimEnd()}` };
  }
}
