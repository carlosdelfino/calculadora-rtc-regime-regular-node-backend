/**
 * Serializa o fragmento tributário BPe normal conforme BpeXmlService Java.
 * Usa uma árvore de campos permitidos na ordem JAXB, sem parser XML, I/O ou assinatura.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { Dec } from './calculo/decimal.js';

const dif = { pDif: null, vDif: null };
const dev = { vDevTrib: null };
const red = { pRedAliq: null, pAliqEfet: null };
const tributo = (aliquota, valor) => ({ [aliquota]: null, gDif: dif, gDevTrib: dev, gRed: red, [valor]: null });
const compra = { tpEnteGov: null, pRedutor: null, tpOperGov: null };
const ibscbs = {
  CST: null, cClassTrib: null, indDoacao: null,
  gIBSCBS: {
    vBC: null,
    gIBSUF: tributo('pIBSUF', 'vIBSUF'),
    gIBSMun: tributo('pIBSMun', 'vIBSMun'),
    vIBS: null,
    gCBS: tributo('pCBS', 'vCBS'),
    gTribRegular: {
      CSTReg: null, cClassTribReg: null, pAliqEfetRegIBSUF: null, vTribRegIBSUF: null,
      pAliqEfetRegIBSMun: null, vTribRegIBSMun: null, pAliqEfetRegCBS: null, vTribRegCBS: null,
    },
    gTribCompraGov: {
      pAliqIBSUF: null, vTribIBSUF: null, pAliqIBSMun: null, vTribIBSMun: null, pAliqCBS: null, vTribCBS: null,
    },
  },
  gEstornoCred: { vIBSEstCred: null, vCBSEstCred: null },
};
const estrutura = { ide: { gCompraGov: compra }, imp: { IBSCBS: ibscbs } };
const objeto = valor => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const falha = (field, message) => new ValidationError(message, [{ field }], 422, 'INVALID_ROC');
const escapar = texto => texto.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');

function elementos(dados, campos, caminho = '') {
  if (!objeto(dados)) throw falha(caminho, 'Informe um objeto para o grupo XML.');
  return Object.entries(campos).map(([nome, filhos]) => {
    if (!Object.hasOwn(dados, nome) || dados[nome] == null) return '';
    const valor = dados[nome];
    const field = caminho ? `${caminho}.${nome}` : nome;
    let conteudo;
    if (filhos) conteudo = elementos(valor, filhos, field);
    else {
      if (!['string', 'number'].includes(typeof valor) || (typeof valor === 'number' && !Number.isFinite(valor))) {
        throw falha(field, 'O campo XML deve ser texto ou número finito.');
      }
      const texto = String(valor);
      if (texto.length > 128 || /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(texto)) {
        throw falha(field, 'O campo contém tamanho ou caracteres incompatíveis com XML 1.0.');
      }
      conteudo = escapar(texto);
    }
    return `<${nome}>${conteudo}</${nome}>`;
  }).join('');
}

/**
 * Serviço de domínio sem estado, composto pela ServiceFactory.
 * Porta BpeXmlService sem dependência de JAXB ou de runtime de servidor.
 */
export class XmlBpeService {
  /**
   * Converte um ROC com um item em infBPe, sem recalcular os valores recebidos.
   * @param {object} roc Resultado de operação com objetos[0].tribCalc.IBSCBS.
   * @param {string} tipo Mnemonico bpe; demais serializadores não foram portados.
   * @returns {string} Fragmento XML 1.0 no namespace BPe, não uma nota completa.
   * @throws {ValidationError} Tipo não suportado ou forma da entrada incompatível.
   */
  gerar(roc, tipo) {
    if (tipo !== 'bpe') {
      throw new ValidationError('Somente a geração de BPe normal foi portada; informe tipo=bpe.', [{ field: 'tipo' }], 422, 'XML_TYPE_NOT_SUPPORTED');
    }
    if (!objeto(roc)) throw falha('roc', 'Informe um objeto ROC.');
    if (!Array.isArray(roc.objetos) || roc.objetos.length !== 1) {
      throw falha('objetos', 'ROC deve conter exatamente um item para BPe normal.');
    }
    const impostos = roc.objetos[0]?.tribCalc?.IBSCBS;
    if (!objeto(impostos) || impostos.CST == null || impostos.cClassTrib == null) {
      throw falha('objetos.0.tribCalc.IBSCBS', 'Informe IBS/CBS com CST e cClassTrib no item ROC.');
    }
    let governamental = roc.oper?.gCompraGov;
    if (governamental != null) {
      if (!objeto(governamental)) throw falha('oper.gCompraGov', 'Informe um objeto para compra governamental.');
      governamental = { ...governamental };
      for (const [campo, maximo] of [['tpEnteGov', 6], ['tpOperGov', 5]]) {
        const valor = governamental[campo];
        if (valor != null && (!Number.isInteger(valor) || valor < 1 || valor > maximo)) {
          throw falha(`oper.gCompraGov.${campo}`, 'Informe um código governamental válido.');
        }
      }
      if (governamental.pRedutor != null) {
        if (!['string', 'number'].includes(typeof governamental.pRedutor)) throw falha('oper.gCompraGov.pRedutor', 'Informe um percentual decimal entre 0 e 100.');
        const texto = String(governamental.pRedutor);
        if (!/^\d{1,3}(\.\d{1,20})?$/.test(texto)) throw falha('oper.gCompraGov.pRedutor', 'Informe um percentual decimal entre 0 e 100.');
        const percentual = Dec.of(texto);
        if (percentual.compareTo(Dec.CEM) > 0) throw falha('oper.gCompraGov.pRedutor', 'Informe um percentual decimal entre 0 e 100.');
        const arredondado = percentual.setScale(4).stripTrailingZeros();
        governamental.pRedutor = arredondado.setScale(Math.max(2, arredondado.s)).toString();
      }
    }
    const dados = { ide: governamental == null ? null : { gCompraGov: governamental }, imp: { IBSCBS: impostos } };
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><infBPe xmlns="http://www.portalfiscal.inf.br/bpe">${elementos(dados, estrutura)}</infBPe>`;
  }
}
