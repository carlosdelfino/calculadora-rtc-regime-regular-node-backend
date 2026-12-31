/**
 * Valida documentos XML fiscais contra os XSD grupo/nota, como XmlService.validarXml do Java.
 * Carrega sob demanda o catálogo compilado do documento e devolve a primeira violação
 * no formato "Erro na linha L, coluna C: ...", sem ecoar valores do documento.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { analisarXml, XmlSintaxeError } from './xml/parser-xml.js';
import { ValidadorXsd, XsdValidacaoError } from './xml/validador-xsd.js';

/** Importações estáticas por documento: analisáveis por bundlers de Workers/Vercel e carregadas só quando usadas. */
const CATALOGOS = {
  nfe: () => import('../data/xsd/nfe.js'), nfce: () => import('../data/xsd/nfce.js'),
  nfse: () => import('../data/xsd/nfse.js'), cte: () => import('../data/xsd/cte.js'),
  'cte-simplificado': () => import('../data/xsd/cte-simplificado.js'), bpe: () => import('../data/xsd/bpe.js'),
  'bpe-tm': () => import('../data/xsd/bpe-tm.js'), nf3e: () => import('../data/xsd/nf3e.js'),
};
const SUBTIPOS = ['grupo', 'nota'];

/**
 * Serviço de domínio composto pela ServiceFactory; mantém validadores em cache por documento.
 * Os catálogos são imutáveis, então o cache é seguro entre requisições concorrentes.
 */
export class XmlValidacaoService {
  constructor() {
    this.validadores = new Map();
  }

  /** @returns {string[]} Mnemonicos validáveis, na ordem do TipoDocumento Java (inclui nfse). */
  tipos() {
    return Object.keys(CATALOGOS);
  }

  /**
   * Valida o XML contra o schema do documento e do subtipo.
   * @param {string} xml Documento UTF-8, sem DOCTYPE.
   * @param {string} tipo Mnemonico (nfe, nfce, nfse, cte, cte-simplificado, bpe, bpe-tm, nf3e), sem diferenciar maiúsculas.
   * @param {string} subtipo grupo (grupo tributário) ou nota (documento completo), sem diferenciar maiúsculas.
   * @returns {Promise<{valido: true, tipo: string, subtipo: string}>} Resultado positivo.
   * @throws {ValidationError} 400 INVALID_PARAMETER para tipo/subtipo; 422 XML_INVALIDO com linha, coluna e regra.
   * @example await new XmlValidacaoService().validar(xml, 'nfe', 'grupo')
   */
  async validar(xml, tipo, subtipo) {
    const documento = typeof tipo === 'string' ? tipo.trim().toLowerCase() : '';
    const conjunto = typeof subtipo === 'string' ? subtipo.trim().toLowerCase() : '';
    if (!Object.hasOwn(CATALOGOS, documento)) throw new ValidationError(`Tipo de documento inválido: informe ${this.tipos().join(', ')}.`, [{ field: 'tipo' }], 400, 'INVALID_PARAMETER');
    if (!SUBTIPOS.includes(conjunto)) throw new ValidationError('Subtipo inválido: informe grupo ou nota.', [{ field: 'subtipo' }], 400, 'INVALID_PARAMETER');
    if (typeof xml !== 'string' || !xml.trim()) throw new ValidationError('Informe o documento XML no corpo.', [{ field: 'xml' }], 400, 'INVALID_XML');
    if (!this.validadores.has(documento)) this.validadores.set(documento, CATALOGOS[documento]().then(m => new ValidadorXsd(m.default)));
    const validador = await this.validadores.get(documento);
    try {
      validador.validar(analisarXml(xml), conjunto);
    } catch (error) {
      if (!(error instanceof XmlSintaxeError) && !(error instanceof XsdValidacaoError)) throw error;
      const regra = error instanceof XsdValidacaoError ? error.codigo : 'xml-bem-formado';
      throw new ValidationError(`Erro na validação do XML: Erro na linha ${error.linha}, coluna ${error.coluna}: ${error.message}`, [{ field: 'xml', linha: error.linha, coluna: error.coluna, regra }], 422, 'XML_INVALIDO');
    }
    return { valido: true, tipo: documento, subtipo: conjunto };
  }
}
