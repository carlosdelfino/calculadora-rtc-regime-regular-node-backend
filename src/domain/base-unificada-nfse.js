/**
 * Calcula as bases unificadas NFS-e (RG e SN) equivalentes ao
 * BaseCalculoUnificadaNfseService Java, incluindo Simples Nacional,
 * documentos de ajuste e locação 99.03.
 * Usa inteiros escalados para preservar valores fiscais sem dependência de runtime.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { FiscalDecimal } from './fiscal-decimal.js';
import { ValidationError } from './validation-error.js';

const tiposAjuste = {
  101: { repercuteIbsCbs: true, repercuteSN: false, requerDescricao: false },
  102: { repercuteIbsCbs: true, repercuteSN: false, requerDescricao: false },
  103: { repercuteIbsCbs: true, repercuteSN: false, requerDescricao: false },
  104: { repercuteIbsCbs: true, repercuteSN: false, requerDescricao: false },
  105: { repercuteIbsCbs: true, repercuteSN: false, requerDescricao: false },
  199: { repercuteIbsCbs: true, repercuteSN: false, requerDescricao: true },
  9: { repercuteIbsCbs: false, repercuteSN: true, requerDescricao: false },
};
const camposMonetarios = ['vServ', 'vDescIncond', 'vISSQN', 'vPIS', 'vCOFINS'];
const camposLocacao = ['pCopropriedade', 'vTotOper', 'vDescIncondTot', 'somaAjustesLocImoveis'];
const camposDocumento = ['tpAjusteBC', 'vAjusteAplic', 'xTpAjusteBC'];
const camposRaiz = ['anoFatoGerador', 'opSimpNac', 'situacao', ...camposMonetarios, 'regApIBSCBSSN', 'documentos', 'locacao'];
const situacoes = new Set(['comum', 'salaoParceiro', 'locacao9903']);
const u12 = 10n ** 12n;
const u24 = 10n ** 24n;

function invalid(message, field) {
  return new ValidationError(message, [{ field }]);
}

function codigoOpcional(value, field, opcoes) {
  if (value === undefined || value === null) return null;
  const code = Number(value);
  if (!['number', 'string'].includes(typeof value) || !Number.isInteger(code) || !opcoes.includes(code) || String(value).trim() !== String(code)) {
    throw invalid(`Código de ${field} deve ser um dos valores ${opcoes.join(', ')}.`, field);
  }
  return code;
}

/**
 * Serviço de domínio da base unificada NFS-e.
 * Não possui I/O ou estado mutável; a Factory controla sua composição.
 */
export class BaseUnificadaNfseService {
  /**
   * Descreve os campos aceitos para geração do OpenAPI.
   * @returns {{campos: string[], tiposAjuste: string[]}} Componentes monetários e códigos de ajuste.
   */
  describe() {
    return { campos: [...camposMonetarios], tiposAjuste: Object.keys(tiposAjuste) };
  }

  /**
   * Calcula as bases RG e SN conforme situação, opção do SN e documentos.
   * Falhas estruturais lançam ValidationError; erros de negócio seguem em `erros` com HTTP 200.
   * @param {object} input DTO flat equivalente ao BaseCalculoUnificadaNfseInput Java.
   * @returns {{baseRG: string|null, baseSN: string|null, avisos: string[], erros: {codigo: string, mensagem: string}[]}}
   * @throws {ValidationError} Contexto, enums ou grupos inválidos.
   */
  calculate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Envie um objeto JSON com o contexto da operação NFS-e.', 'body');
    for (const key of Object.keys(input)) {
      if (!camposRaiz.includes(key)) throw invalid('Campo não reconhecido neste endpoint.', key);
    }
    const year = this.parseYear(input.anoFatoGerador);
    const opcao = codigoOpcional(input.opSimpNac, 'opSimpNac', [1, 2, 3, 4]);
    if (opcao === null) throw invalid('A opção pelo Simples Nacional é obrigatória.', 'opSimpNac');
    if (typeof input.situacao !== 'string' || !situacoes.has(input.situacao)) throw invalid('Situação deve ser comum, salaoParceiro ou locacao9903.', 'situacao');
    const situacao = input.situacao;
    const regime = codigoOpcional(input.regApIBSCBSSN, 'regApIBSCBSSN', [1, 2, 3]);
    const valores = Object.fromEntries(camposMonetarios.map(field => [field, input[field] === undefined || input[field] === null ? 0n : FiscalDecimal.parseSigned(input[field], field)]));
    const locacao = this.parseLocacao(input.locacao, situacao);
    const { docs, docAvisos, erros } = this.parseDocumentos(input.documentos, situacao === 'locacao9903');

    const avisos = [];
    if (situacao === 'locacao9903' && docs.ignorados > 0) avisos.push(`Documentos de ajuste ignorados na locação: ${docs.ignorados} documento(s) não agregados.`);
    if (situacao !== 'locacao9903' && input.locacao !== undefined && input.locacao !== null) avisos.push('Grupo locacao informado fora de contexto foi ignorado.');
    if (situacao === 'locacao9903' && [2, 3].includes(opcao)) erros.push({ codigo: 'EXXX-LOC-SN', mensagem: 'Locação 99.03 é vedada para MEI e optante ME/EPP.' });
    if (opcao === 2) {
      if (docs.total > 0) erros.push({ codigo: 'E0436', mensagem: 'Documentos de ajuste não são agregados para MEI.' });
      return { baseRG: null, baseSN: null, avisos: ['E1302 MEI possui tributação própria; bases RG e SN não se aplicam.', ...docAvisos], erros };
    }
    if (([3, 4].includes(opcao) && regime === null) || (opcao === 1 && regime !== null)) {
      erros.push({ codigo: 'EXXX-REGAP', mensagem: 'Regime de apuração IBS/CBS SN é obrigatório para optantes e proibido para não optante.' });
    }
    if (opcao === 4 && regime !== null) avisos.push('Opção pelo Simples Nacional pendente de confirmação; base SN calculada em caráter provisório.');

    const locacaoAtiva = situacao === 'locacao9903' && locacao;
    const proporcional = valor => locacaoAtiva ? FiscalDecimal.multiply(valor, locacao.pCopropriedade) : 0n;
    const bruto = locacaoAtiva ? proporcional(locacao.vTotOper) : valores.vServ * u12;
    const desconto = locacaoAtiva ? proporcional(locacao.vDescIncondTot) : valores.vDescIncond * u12;
    const issqn = year < 2033 ? valores.vISSQN * u12 : 0n;
    const pisCofins = year === 2026 ? (valores.vPIS + valores.vCOFINS) * u12 : 0n;
    const ajustesIbsCbs = locacaoAtiva ? proporcional(locacao.somaAjustesLocImoveis) : docs.somaIbsCbs * u12;
    const ajustesSN = !locacaoAtiva && situacao === 'salaoParceiro' && regime !== 3 ? docs.somaSN * u12 : 0n;

    if (!locacaoAtiva && docs.somaIbsCbs >= valores.vServ && docs.somaIbsCbs > 0n) {
      erros.push({ codigo: 'E1534', mensagem: 'Soma dos ajustes à base de cálculo não pode igualar ou exceder o valor do serviço.' });
    }

    const baseRG = bruto - desconto - ajustesIbsCbs - issqn - pisCofins;
    const calculaSN = [3, 4].includes(opcao) && regime !== null;
    const ajustesBaseSN = locacaoAtiva ? 0n : ajustesIbsCbs;
    const baseSN = calculaSN ? bruto - desconto - ajustesBaseSN - ajustesSN : null;
    const publicadoRG = this.publicar(baseRG, erros);
    const publicadoSN = baseSN === null ? null : this.publicar(baseSN, erros);
    return { baseRG: publicadoRG, baseSN: publicadoSN, avisos: [...avisos, ...docAvisos], erros };
  }

  parseYear(value) {
    if (!Number.isInteger(value) || value < 1 || value > 9999) throw invalid('O ano do fato gerador deve ser inteiro entre 1 e 9999.', 'anoFatoGerador');
    return value;
  }

  parseLocacao(value, situacao) {
    if (value === undefined || value === null) {
      if (situacao === 'locacao9903') throw invalid('Grupo locacao é obrigatório quando situacao=locacao9903.', 'locacao');
      return null;
    }
    if (typeof value !== 'object' || Array.isArray(value)) throw invalid('Grupo locacao deve ser um objeto.', 'locacao');
    for (const key of Object.keys(value)) {
      if (!camposLocacao.includes(key)) throw invalid('Campo não reconhecido no grupo locacao.', `locacao.${key}`);
    }
    const parsed = Object.fromEntries(camposLocacao.map(field => {
      if (value[field] === undefined || value[field] === null) throw invalid('Todos os campos de locacao são obrigatórios.', `locacao.${field}`);
      return [field, FiscalDecimal.parse(value[field], `locacao.${field}`)];
    }));
    return situacao === 'locacao9903' ? parsed : null;
  }

  parseDocumentos(value, locacaoContexto) {
    const erros = [];
    const docAvisos = [];
    let somaIbsCbs = 0n;
    let somaSN = 0n;
    let ignorados = 0;
    if (value === undefined || value === null) return { docs: { somaIbsCbs, somaSN, total: 0, ignorados }, docAvisos, erros };
    if (!Array.isArray(value)) throw invalid('documentos deve ser uma lista de ajustes.', 'documentos');
    let indice = 0;
    for (const doc of value) {
      indice += 1;
      const prefix = `documentos.${indice - 1}`;
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw invalid('Documento de ajuste deve ser um objeto.', prefix);
      for (const key of Object.keys(doc)) {
        if (!camposDocumento.includes(key)) throw invalid('Campo não reconhecido no documento de ajuste.', `${prefix}.${key}`);
      }
      if (typeof doc.tpAjusteBC !== 'string' || !doc.tpAjusteBC.trim()) throw invalid('tpAjusteBC é obrigatório e não pode ser vazio.', `${prefix}.tpAjusteBC`);
      if (doc.vAjusteAplic === undefined || doc.vAjusteAplic === null) throw invalid('vAjusteAplic é obrigatório.', `${prefix}.vAjusteAplic`);
      if (doc.xTpAjusteBC !== undefined && doc.xTpAjusteBC !== null && typeof doc.xTpAjusteBC !== 'string') throw invalid('xTpAjusteBC deve ser texto.', `${prefix}.xTpAjusteBC`);
      const valor = FiscalDecimal.parse(doc.vAjusteAplic, `${prefix}.vAjusteAplic`);
      const tipo = tiposAjuste[doc.tpAjusteBC];
      if (!tipo) {
        docAvisos.push(`Tipo de ajuste ${doc.tpAjusteBC} desconhecido ignorado.`);
        ignorados += 1;
        continue;
      }
      if (tipo.requerDescricao && (!doc.xTpAjusteBC || !doc.xTpAjusteBC.trim())) {
        erros.push({ codigo: 'LEIAUTE-XTP', mensagem: 'Tipo de ajuste 199 exige descrição em xTpAjusteBC; documento excluído das somas.' });
        continue;
      }
      if (locacaoContexto) {
        ignorados += 1;
        continue;
      }
      if (tipo.repercuteIbsCbs) somaIbsCbs += valor;
      if (tipo.repercuteSN) somaSN += valor;
    }
    return { docs: { somaIbsCbs, somaSN, total: value.length, ignorados }, docAvisos, erros };
  }

  /**
   * Publica a base em duas casas e registra erro de negócio quando negativa.
   * @param {bigint} value Soma exata em unidades de 10^-24 reais.
   * @param {{codigo: string, mensagem: string}[]} erros Lista mutável de diagnósticos.
   * @returns {string} Valor publicado com HALF_EVEN.
   */
  publicar(value, erros) {
    const publicado = FiscalDecimal.publish(value, u24);
    if (value < 0n && publicado !== '0.00') erros.push({ codigo: 'BASE-NEGATIVA', mensagem: 'Base de cálculo negativa; revise componentes e ajustes antes de utilizar o resultado.' });
    return publicado;
  }
}
