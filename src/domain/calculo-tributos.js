/**
 * Pipeline de cálculo de tributos do regime geral (POST /calculadora/regime-geral).
 * Porta CalculadoraService + ProcessamentoItemService + CalculoTributoService +
 * CalculoCbsIbsService + CalculoImpostoSeletivoService + MemoriaCalculoService do
 * Java, com os catálogos Flyway injetados em vez de banco.
 * As expressões do TRATAMENTO_TRIBUTARIO são avaliadas pelo parser restrito de
 * calculo/expressao.js sobre Dec (BigDecimal equivalente), sem eval.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { Dec } from './calculo/decimal.js';
import { avaliarExpressao, ErroExpressao } from './calculo/expressao.js';
import {
  ufs, municipios, ncms, nbsDescricoes, ncmAplicaveis, excecoesNcmAplicavel,
  nbsAplicaveis, excecoesNbsAplicavel, aliquotasAdValorem, aliquotasAdValoremProduto,
  excecoesAdValoremProduto, aliquotasAdRem, aliquotasAdRemProduto,
  excecoesAdRemProduto, aliquotasAdValoremServico, excecoesAdValoremServico,
  aliquotasReferencia, aliquotasPadrao, fundamentacoesClassificacao,
  fundamentacoesLegais, redutoresCompraGovernamental, transferenciasCbs,
  tiposDfeCompletos,
} from '../data/dados-abertos-catalogo.js';
import {
  situacoes, tributosSituacao, percentuaisReducao, tiposDfeClassificacao,
  tratamentosClassificacao,
} from '../data/classificacoes-catalogo.js';
import { tratamentosCalculo, classificacoesCalculo } from '../data/calculo-catalogo.js';
import { validarItem, validarOperacao } from './validacao-estrutural.js';
import { errosRegCal } from '../data/catalogo-erros.js';

const TRIBUTO = { IS: 1, CBS: 2, IBS_UF: 3, IBS_MUN: 4 };
/** ANO_LIMITE_SUPERIOR_ALIQUOTAS_NOMINAIS do Java 1.8.0: nominais proibidas até 2027 e exigidas a partir de 2028. */
const ANO_MIN_ALIQUOTAS_NOMINAIS = 2028;
const ANO_MIN_COMPRA_GOV = 2027;
/** TipoEnteGovernamental.tipoEnteEquivalente do Java: 1 União, 2/3 Estado, 4/5/6 Município. */
const ENTE_EQUIVALENTE = Object.freeze({ 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4 });
const TRIO_RIGIDO = new Set(['NFE', 'NFCE', 'NFSE']);
const NCM_APLICAVEL = new Set(['NFSE', 'NFE', 'NFCE']);
const NBS_APLICAVEL = new Set(['NFSE']);
const IS_APLICAVEL = new Set(['NFE', 'NFCE']);
const EXCECAO_NOMENCLATURA = new Set(['200038', '515001']);
const NCM_ZERO = new Set(['00', '00000000']);
// Constantes da monofasia setorial, fixadas em CalculoCbsIbsService.
const MONO = {
  PBIO: Dec.of(30), PDIF: Dec.of(100), VARIACAO_EAC: Dec.of(5),
  ALIQUOTA_EAC: Dec.of('0.1922'), ALIQUOTA_GASOLINA_TIPO_A: Dec.of('0.7925'),
};

const erro = (msg, status, code, details = []) => new ValidationError(msg, details, status, code);
const validacao = (msg, details) => erro(msg, 422, 'BUSINESS_VALIDATION', details);
const regraCatalogada = (falha, codigo, campo = null) => Object.assign(falha, { codigoObservabilidade: codigo, campoObservabilidade: campo });
const naoEncontrado = (msg, codigo, campo = null) => regraCatalogada(erro(msg, 404, 'NOT_FOUND'), codigo, campo);
const campoInvalido = msg => erro(msg, 400, 'INVALID_FIELD');
const interno = msg => erro(msg, 500, 'INTERNAL_ERROR');
const branco = v => v === null || v === undefined || String(v).trim() === '';
const vigente = (inicio, fim, data) => inicio <= data && (!fim || fim >= data);

const normalizarSigla = sigla => (sigla ?? '').toUpperCase().replace(/[\s\-_]/g, '');
const percentualParaFracao = d => (d === null ? null : d.movePointLeft(2));
const fracaoParaPercentual = d => (d === null ? null : d.movePointRight(2));
const arredondarValorFiscal = d => (d === null ? null : d.setScale(2));
const arredondarAliquotaPublicada = d => (d === null ? null : d.setScale(4));
const publicarAliquota = fracao => percentualParaFracao(arredondarAliquotaPublicada(fracaoParaPercentual(fracao)));
const nulo = v => v === null || v === undefined;

/**
 * Serviço de apuração CBS/IBS/IS por item, com saída no leiaute ROC.
 * Dependências injetáveis: catalogos (testes podem substituir) e os interruptores
 * calculoIbsHabilitado e memoriaCalculoHabilitada (application-*.yml do Java).
 */
export class CalculoTributosService {
  /**
   * @param {object} [deps] {calculoIbsHabilitado, memoriaCalculoHabilitada, catalogos}.
   */
  constructor(deps = {}) {
    this.calculoIbsHabilitado = deps.calculoIbsHabilitado ?? true;
    this.memoriaCalculoHabilitada = deps.memoriaCalculoHabilitada ?? true;
    const c = deps.catalogos ?? {};
    this.ufs = c.ufs ?? ufs;
    this.municipios = c.municipios ?? municipios;
    this.ncms = c.ncms ?? ncms;
    this.nbs = c.nbsDescricoes ?? nbsDescricoes;
    this.situacoes = c.situacoes ?? situacoes;
    this.tributosSituacao = c.tributosSituacao ?? tributosSituacao;
    this.classificacoes = c.classificacoesCalculo ?? classificacoesCalculo;
    this.tratamentosClassificacao = c.tratamentosClassificacao ?? tratamentosClassificacao;
    this.tratamentos = c.tratamentosCalculo ?? tratamentosCalculo;
    this.percentuaisReducao = c.percentuaisReducao ?? percentuaisReducao;
    this.tiposDfeClassificacao = c.tiposDfeClassificacao ?? tiposDfeClassificacao;
    this.tiposDfe = c.tiposDfeCompletos ?? tiposDfeCompletos;
    this.ncmAplicaveis = c.ncmAplicaveis ?? ncmAplicaveis;
    this.excecoesNcm = c.excecoesNcmAplicavel ?? excecoesNcmAplicavel;
    this.nbsAplicaveis = c.nbsAplicaveis ?? nbsAplicaveis;
    this.excecoesNbs = c.excecoesNbsAplicavel ?? excecoesNbsAplicavel;
    this.aliquotasAdValorem = c.aliquotasAdValorem ?? aliquotasAdValorem;
    this.aliquotasAdValoremProduto = c.aliquotasAdValoremProduto ?? aliquotasAdValoremProduto;
    this.excecoesAdValoremProduto = c.excecoesAdValoremProduto ?? excecoesAdValoremProduto;
    this.aliquotasAdRem = c.aliquotasAdRem ?? aliquotasAdRem;
    this.aliquotasAdRemProduto = c.aliquotasAdRemProduto ?? aliquotasAdRemProduto;
    this.excecoesAdRemProduto = c.excecoesAdRemProduto ?? excecoesAdRemProduto;
    this.aliquotasAdValoremServico = c.aliquotasAdValoremServico ?? aliquotasAdValoremServico;
    this.excecoesAdValoremServico = c.excecoesAdValoremServico ?? excecoesAdValoremServico;
    this.aliquotasReferencia = c.aliquotasReferencia ?? aliquotasReferencia;
    this.aliquotasPadrao = c.aliquotasPadrao ?? aliquotasPadrao;
    this.fundamentacoesClassificacao = c.fundamentacoesClassificacao ?? fundamentacoesClassificacao;
    this.fundamentacoesLegais = c.fundamentacoesLegais ?? fundamentacoesLegais;
    this.redutores = c.redutoresCompraGovernamental ?? redutoresCompraGovernamental;
    this.transferenciasCbs = c.transferenciasCbs ?? transferenciasCbs;
  }

  /**
   * Apura todos os itens da operação e monta o documento ROC.
   * @param {object} input OperacaoInput: municipio, uf?, tpDoc?, dhFatoGerador/dataHoraEmissao, gCompraGov?, itens[].
   * @returns {object} ROCDomain {oper, objetos, total} + campos auxiliares de saída.
   * @throws {ValidationError} Rejeições do pipeline Java mapeadas para o status equivalente.
   */
  calcularRegimeGeral(input, observabilidade = false) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw campoInvalido('Informe um objeto JSON.');
    }
    if (observabilidade) {
      const violacoes = validarOperacao(input);
      if (violacoes.length) {
        throw erro(`O cálculo contém ${violacoes.length} erro(s).`, 422, 'BUSINESS_VALIDATION', violacoes);
      }
    }
    let data, tipoDfe, tpEnteGov, itens;
    try {
      data = this.#dataFatoGerador(input);
      let uf = input.uf;
      const municipio = this.#codigoMunicipio(input.municipio);
      if (uf === null || uf === undefined) {
        uf = this.#ufPorMunicipio(municipio);
      }
      this.#validarUf(uf);
      this.#validarMunicipio(municipio, uf);
      tipoDfe = this.#buscarTipoDfe(input.tpDoc, data);
      itens = Array.isArray(input.itens) && input.itens.length ? input.itens : null;
      if (!itens) throw campoInvalido('A operação deve informar ao menos um item.');
      tpEnteGov = input.gCompraGov?.tpEnteGov ?? null;
      if (tpEnteGov !== null && ![1, 2, 3, 4, 5, 6].includes(tpEnteGov)) {
        throw campoInvalido('Tipo de ente governamental inválido.');
      }
      // TipoOperacaoGovernamental do Java aceita 1 a 5; outro código é rejeitado na desserialização (4xx).
      const tpOperGov = input.gCompraGov?.tpOperGov ?? null;
      if (tpOperGov !== null && ![1, 2, 3, 4, 5].includes(tpOperGov)) {
        throw campoInvalido('Tipo de operação governamental inválido.');
      }
    } catch (error) {
      if (!observabilidade || !(error instanceof ValidationError)) throw error;
      const detalhe = this.#erroDetalhe(error, null);
      throw erro(`O cálculo contém 1 erro(s).`, 422, 'BUSINESS_VALIDATION', [detalhe.erros[0]]);
    }
    const detalhes = itens.map((item, index) => {
      const nObj = item?.numero ?? (observabilidade ? index + 1 : null);
      try {
        if (observabilidade) {
          const violacoes = validarItem(item, index);
          if (violacoes.length) return { nObj, estadoItem: 'INCONSISTENCIA_ENTRADA', erros: violacoes };
        }
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw campoInvalido('Informe um objeto para o item.');
        const tribCalc = this.#processarItem({ ...item }, input, data, tipoDfe, tpEnteGov);
        return observabilidade
          ? { nObj, tribCalc, estadoItem: item.aliquotasNominais != null ? 'CALCULO_SIMULADO' : 'CALCULADO' }
          : { nObj, tribCalc, calculoSimulado: item.aliquotasNominais != null };
      } catch (error) {
        if (!observabilidade) throw error;
        return { nObj, ...this.#erroDetalhe(error, index) };
      }
    });
    detalhes.sort((a, b) => (a.nObj ?? 0) - (b.nObj ?? 0));
    return {
      oper: this.#montarOperacao(input, tpEnteGov, data),
      objetos: detalhes,
      total: detalhes.some(item => item.tribCalc) ? { tribCalc: montarTotais(detalhes.filter(item => item.tribCalc)) } : null,
    };
  }

  /**
   * Converte uma exceção em ErroDetalhe de observabilidade (ProblemType Java).
   * @param {Error} error exceção capturada.
   * @param {number|null} index índice do item ou null para erro global.
   */
  #erroDetalhe(error, index) {
    const conhecida = error instanceof ValidationError && error.status < 500;
    const marcador = error instanceof ValidationError ? error.codigoObservabilidade
      ?? (error.code === 'BUSINESS_VALIDATION' ? 'REG-023' : error.code === 'INVALID_FIELD' ? 'REG-024' : null) : null;
    const catalogada = marcador && errosRegCal.find(([codigo]) => codigo === marcador);
    const codigoErro = catalogada ? catalogada[0] : conhecida ? error.code : 'CAL-999';
    const estadoItem = codigoErro === 'CAL-007' ? 'NAO_IMPLEMENTADO'
      : codigoErro.startsWith('CAL') || !conhecida ? 'FALHA_TECNICA' : 'INCONSISTENCIA_ENTRADA';
    const campoErro = error instanceof ValidationError ? error.campoObservabilidade ?? error.details?.[0]?.field ?? null : null;
    const base = index === null ? '#' : `#/itens/${index}`;
    return {
      estadoItem,
      erros: [{ code: codigoErro, title: catalogada ? catalogada[1] : conhecida ? error.message : 'Falha técnica no cálculo.',
        detail: catalogada || conhecida ? error.message : 'Não foi possível calcular o item.', pointer: `${base}${campoErro ? `/${String(campoErro).replaceAll('.', '/')}` : ''}` }],
    };
  }

  #dataFatoGerador(input) {
    const bruta = input.dhFatoGerador ?? input.dataHoraEmissao;
    if (branco(bruta)) throw regraCatalogada(campoInvalido('Informe a data/hora do fato gerador ou da emissão.'), 'REG-021');
    const texto = String(bruta).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) throw campoInvalido('Data do fato gerador inválida.');
    return texto;
  }

  #codigoMunicipio(valor) {
    if (!Number.isInteger(valor)) throw campoInvalido('Informe o código IBGE do município.');
    return valor;
  }

  #ufPorMunicipio(codigo) {
    const m = this.municipios.find(([cd]) => cd === codigo);
    if (!m) throw naoEncontrado('Município não encontrado.', 'REG-019');
    const uf = this.ufs.find(([cd]) => cd === m[1]);
    if (!uf) throw naoEncontrado('UF do município não encontrada.', 'REG-020');
    return uf[1];
  }

  #validarUf(sigla) {
    if (branco(sigla) || !this.ufs.some(([, s]) => s === String(sigla).toUpperCase())) {
      throw naoEncontrado('UF não encontrada.', 'REG-020');
    }
  }

  #validarMunicipio(codigo, siglaUf) {
    const m = this.municipios.find(([cd]) => cd === codigo);
    if (!m) throw naoEncontrado('Município não encontrado.', 'REG-019');
    const uf = this.ufs.find(([cd]) => cd === m[1]);
    if (!uf || uf[1] !== String(siglaUf).toUpperCase()) {
      throw regraCatalogada(validacao('Município não pertence à UF informada.', [{ field: 'municipio' }]), 'REG-018');
    }
  }

  #buscarTipoDfe(tpDoc, data) {
    if (tpDoc === null || tpDoc === undefined) return null;
    const t = this.tiposDfe.find(([, , , , tipo, , , ini, fim]) => tipo === tpDoc && vigente(ini, fim, data));
    if (!t) throw naoEncontrado('Tipo de documento fiscal não encontrado para a data.', 'REG-028', 'tpDoc');
    // TipoDfeNaoTratadoException estende ValidacaoException no Java: 422 (Teste_validacao_26).
    if (!t[5]) throw regraCatalogada(validacao('Tipo de documento fiscal não tratado pela calculadora.', [{ field: 'tpDoc' }]), 'REG-038', 'tpDoc');
    return { id: t[0], sigla: t[1], tipo: t[4], permiteNcmZero: !!t[6] };
  }

  // ───────────────────────── Processamento do item ─────────────────────────

  #processarItem(item, operacao, data, tipoDfe, tpEnteGov) {
    const itemOk = { ...item };
    if (nulo(itemOk.numero) || !Number.isInteger(itemOk.numero)) {
      throw campoInvalido('Informe o número do item.');
    }
    itemOk.quantidade = nulo(itemOk.quantidade) ? Dec.UM : this.#decimal(itemOk.quantidade, 'quantidade');
    itemOk.unidade = itemOk.unidade ?? 'UN';
    if (tipoDfe?.permiteNcmZero && NCM_ZERO.has(String(itemOk.ncm ?? '').trim())) itemOk.ncm = null;
    const impostoSeletivo = itemOk.impostoSeletivo ?? null;
    if (impostoSeletivo) {
      impostoSeletivo.baseCalculo = this.#decimalOpcional(impostoSeletivo.baseCalculo, 'impostoSeletivo.baseCalculo');
      impostoSeletivo.quantidade = this.#decimalOpcional(impostoSeletivo.quantidade, 'impostoSeletivo.quantidade');
      impostoSeletivo.impostoInformado = this.#decimalOpcional(impostoSeletivo.impostoInformado, 'impostoSeletivo.impostoInformado');
    }
    itemOk.baseCalculo = this.#decimalOpcional(itemOk.baseCalculo, 'baseCalculo');
    const componentes = itemOk.gComponentesBC;
    if (componentes && Object.values(componentes).some(v => v !== null && v !== undefined)) {
      this.#validarBaseComComponentes(operacao, itemOk, componentes, data);
    } else {
      this.#validarBaseCalculoLegado(itemOk);
    }
    this.#validarNcmNbs(itemOk.ncm, itemOk.nbs, data);
    this.#validarCst(itemOk.cst, TRIBUTO.CBS, data, 'CBS e IBS');
    this.#validarAliquotasNominais(itemOk, data);
    const modelo = this.#obterTratamentoClassificacao(itemOk, data, tipoDfe);
    const codigoUf = this.#codigoUf(operacao.uf ?? this.#ufPorMunicipio(operacao.municipio));
    const pRedutor = this.#valorRedutor(tpEnteGov, data);
    const trib = this.#calcular(itemOk, modelo, data, codigoUf, operacao.municipio, tpEnteGov, pRedutor);
    return trib;
  }

  #decimal(valor, campo) {
    const d = this.#decimalOpcional(valor, campo);
    if (d === null) throw campoInvalido(`Informe ${campo}.`);
    return d;
  }

  #decimalOpcional(valor, campo) {
    if (nulo(valor)) return null;
    try { return Dec.of(valor); } catch { throw campoInvalido(`${campo} deve ser decimal.`); }
  }

  #validarBaseComComponentes(operacao, item, componentes, data) {
    // A base unificada já foi portada; aqui replica-se apenas a derivação mínima
    // exigida pelo ProcessamentoItemService: soma dos componentes obrigatórios.
    const soma = ['vServ', 'vProd', 'vFrete', 'vSeg', 'vOutras', 'vBC']
      .reduce((acc, k) => acc.add(this.#decimalOpcional(componentes[k], `gComponentesBC.${k}`) ?? Dec.ZERO), Dec.ZERO)
      .subtract(this.#decimalOpcional(componentes.vDesc, 'gComponentesBC.vDesc') ?? Dec.ZERO);
    const impostoSeletivo = item.impostoSeletivo;
    const alvo = impostoSeletivo ? 'IS' : 'RG';
    if (soma.signum() < 0) throw regraCatalogada(validacao(`A base de cálculo ${alvo === 'IS' ? 'do Imposto Seletivo ' : ''}calculada a partir dos componentes é negativa`, [{ field: 'gComponentesBC' }]), 'REG-034', 'baseCalculo');
    const declarada = impostoSeletivo ? impostoSeletivo.baseCalculo : item.baseCalculo;
    if (declarada !== null && declarada.compareTo(soma) !== 0) {
      throw regraCatalogada(validacao('Base de cálculo informada difere da soma dos componentes.', [{ field: 'baseCalculo' }]), 'REG-034');
    }
    if (declarada === null) {
      if (impostoSeletivo) impostoSeletivo.baseCalculo = soma;
      else item.baseCalculo = soma;
    }
  }

  #validarBaseCalculoLegado(item) {
    const is = item.impostoSeletivo;
    if (!is) {
      if (item.baseCalculo === null) throw regraCatalogada(validacao('A base de cálculo deve ser informada.', [{ field: 'baseCalculo' }]), 'REG-025');
      return;
    }
    if (is.baseCalculo === null) {
      throw regraCatalogada(validacao('A base de cálculo do Imposto Seletivo deve ser informada quando o grupo de Imposto Seletivo é informado', [{ field: 'impostoSeletivo.baseCalculo' }]), 'REG-025', 'impostoSeletivo/baseCalculo');
    }
    const isInformado = is.impostoInformado ?? Dec.ZERO;
    if (item.baseCalculo === null) {
      item.baseCalculo = is.baseCalculo.add(isInformado);
      return;
    }
    if (is.impostoInformado !== null) {
      if (item.baseCalculo.compareTo(is.baseCalculo.add(is.impostoInformado)) !== 0) {
        throw regraCatalogada(validacao('Base de cálculo do item inconsistente com a base e o imposto informados do Imposto Seletivo.', [{ field: 'baseCalculo' }]), 'REG-026');
      }
    } else if (item.baseCalculo.compareTo(is.baseCalculo) < 0) {
      throw regraCatalogada(validacao('Base de cálculo do item menor que a base do Imposto Seletivo.', [{ field: 'baseCalculo' }]), 'REG-027');
    }
  }

  #existeNcm(ncm, data) {
    return this.ncms.some(([cd, , ini, fim]) => cd === ncm && vigente(ini, fim, data));
  }

  #existeNbs(nbs, data) {
    return this.nbs.some(([cd, , ini, fim]) => cd === nbs && vigente(ini, fim, data));
  }

  #validarNcmNbs(ncm, nbs, data) {
    if (!branco(ncm) && !branco(nbs)) throw regraCatalogada(validacao('Informe NCM ou NBS, não ambos.', [{ field: 'ncm' }, { field: 'nbs' }]), 'REG-001');
    if (!branco(ncm) && !this.#existeNcm(String(ncm).trim(), data)) throw naoEncontrado('NCM não encontrado para a data.', 'REG-002');
    if (!branco(nbs) && !this.#existeNbs(String(nbs).trim(), data)) throw naoEncontrado('NBS não encontrado para a data.', 'REG-003');
  }

  #situacao(cst, idTributo, data) {
    const s = this.situacoes.find(([id, cd, , ini, fim]) =>
      cd === cst && vigente(ini, fim, data) &&
      this.tributosSituacao.some(([sitr, tbto, tini, tfim]) => sitr === id && tbto === idTributo && vigente(tini, tfim, data)));
    return s ? { id: s[0], cd: s[1], inGrupoIbsCbs: !!s[5], inGrupoReducao: !!s[6], inGrupoDiferimento: !!s[7] } : null;
  }

  #validarCst(cst, idTributo, data, nome) {
    if (branco(cst) || !this.#situacao(String(cst).trim(), idTributo, data)) {
      throw naoEncontrado(`Situação tributária ${cst} não encontrada para ${nome}.`, 'REG-004');
    }
  }

  #validarAliquotasNominais(item, data) {
    const informou = a => !!a && (a.cbs != null || a.ibsEstadual != null || a.ibsMunicipal != null
      || (a.impostoSeletivo && (a.impostoSeletivo.adValorem != null || a.impostoSeletivo.adRem != null)));
    const ano = Number(data.slice(0, 4));
    if (ano < ANO_MIN_ALIQUOTAS_NOMINAIS) {
      if (informou(item.aliquotasNominais)) {
        throw regraCatalogada(validacao('Alíquotas nominais não são admitidas antes de 2028.', [{ field: 'aliquotasNominais' }]), 'REG-036');
      }
      return;
    }
    const situacao = this.#situacao(String(item.cst ?? '').trim(), TRIBUTO.CBS, data);
    if (!situacao?.inGrupoIbsCbs) return;
    const a = item.aliquotasNominais;
    if (!a || a.cbs == null || a.ibsEstadual == null || a.ibsMunicipal == null) {
      throw regraCatalogada(validacao('Alíquotas nominais de CBS, IBS estadual e municipal são obrigatórias a partir de 2028.', [{ field: 'aliquotasNominais' }]), 'REG-037');
    }
  }

  #codigoUf(sigla) {
    const uf = this.ufs.find(([, s]) => s === String(sigla).toUpperCase());
    if (!uf) throw naoEncontrado('UF não encontrada.', 'REG-020');
    return uf[0];
  }

  #valorRedutor(tpEnteGov, data) {
    if (tpEnteGov === null) return Dec.ZERO;
    const r = this.redutores.find(([valor, ini, fim]) => vigente(ini, fim, data));
    if (!r) throw interno('Redutor de compra governamental não encontrada.');
    return Dec.of(r[0]);
  }

  // ─────────────── Resolução de classificação e tratamento ───────────────

  #buscarClassificacao(codigo, idTributo, data, nome) {
    const c = this.classificacoes.find(row => {
      const [id, cd, sitr, , , , , , , , , ini, fim] = row;
      if (cd !== String(codigo ?? '').trim() || !vigente(ini, fim, data)) return false;
      const s = this.situacoes.find(([sid, , , sini, sfim]) => sid === sitr && vigente(sini, sfim, data));
      return s && this.tributosSituacao.some(([sitrId, tbto, tini, tfim]) =>
        sitrId === sitr && tbto === idTributo && vigente(tini, tfim, data));
    });
    if (!c) throw naoEncontrado(`Classificação tributária ${codigo} não encontrada para ${nome}.`, 'REG-005');
    const situacao = this.situacoes.find(([sid]) => sid === c[2]);
    return {
      id: c[0], codigo: c[1], cst: situacao[1], tipoAliquota: c[3], nomenclatura: c[4],
      gMonoPadrao: !!c[5], gMonoReten: !!c[6], gMonoRet: !!c[7], gMonoDif: !!c[8],
      gEstornoCred: !!c[9], memoriaCalculo: c[10],
    };
  }

  #buscarTratamento(idClassificacao, data) {
    const vinculo = this.tratamentosClassificacao.find(([cltr, , ini, fim]) => cltr === idClassificacao && vigente(ini, fim, data));
    if (!vinculo) throw naoEncontrado('Tratamento tributário não encontrado para a classificação e data.', 'REG-008', 'cClassTrib');
    const t = this.tratamentos.find(row => row[0] === vinculo[1] && vigente(row[15], row[16], data));
    if (!t) throw naoEncontrado('Tratamento tributário não encontrado para a classificação e data.', 'REG-008', 'cClassTrib');
    return {
      idClassificacaoTributaria: idClassificacao, idTratamentoTributario: t[0],
      descricao: t[1], incompativelComSuspensao: !!t[2], exigeGrupoDesoneracao: !!t[3],
      possuiPercentualReducao: !!t[4], possuiAjuste: !!t[5], possuiRedutor: !!t[6],
      possuiMonofasia: !!t[7], expressaoAliquota: t[8], expressaoAliquotaEfetiva: t[9],
      expressaoBaseCalculo: t[10], expressaoTributoCalculado: t[11],
      expressaoTributoDevido: t[12], expressaoPercentualDiferimento: t[13],
      expressaoValorDiferimento: t[14],
    };
  }

  #validarVinculoTipoDfe(tipoDfe, idClassificacao, codigo, data, tributos) {
    if (!tipoDfe) return;
    const vinculado = this.tiposDfeClassificacao.some(([cltr, tpdf, ini, fim]) =>
      cltr === idClassificacao && tpdf === tipoDfe.id && vigente(ini, fim, data));
    if (!vinculado) {
      throw regraCatalogada(validacao(`Classificação tributária ${codigo} não vinculada ao documento ${tipoDfe.tipo} (${tributos}).`, [{ field: 'tpDoc' }]), 'REG-029', 'cClassTrib');
    }
  }

  #obterTratamentoClassificacao(item, data, tipoDfe) {
    let cltr = this.#buscarClassificacao(item.cClassTrib, TRIBUTO.CBS, data, 'CBS e IBS');
    this.#validarCltrCst(cltr, item.cst, 'CBS e IBS');
    this.#validarVinculoTipoDfe(tipoDfe, cltr.id, cltr.codigo, data, 'CBS e IBS');
    let trat = this.#buscarTratamento(cltr.id, data);
    let tratDesoneracao = null;
    let temDesoneracao = false;
    if (trat.exigeGrupoDesoneracao) {
      if (!item.tributacaoRegular) {
        throw regraCatalogada(validacao('Grupo de tributação regular obrigatório para esta classificação.', [{ field: 'tributacaoRegular' }]), 'REG-009');
      }
      tratDesoneracao = trat;
      cltr = this.#buscarClassificacao(item.tributacaoRegular.cClassTrib, TRIBUTO.CBS, data, 'CBS e IBS');
      this.#validarCltrCst(cltr, item.tributacaoRegular.cst, 'CBS e IBS');
      this.#validarVinculoTipoDfe(tipoDfe, cltr.id, cltr.codigo, data, 'CBS e IBS');
      trat = this.#buscarTratamento(cltr.id, data);
      if (trat.incompativelComSuspensao) {
        throw regraCatalogada(validacao('Classificação de tributação regular incompatível com suspensão.', [{ field: 'tributacaoRegular.cClassTrib' }]), 'REG-010');
      }
      temDesoneracao = true;
    } else if (item.tributacaoRegular) {
      throw regraCatalogada(validacao('Grupo de tributação regular informado indevidamente para esta classificação.', [{ field: 'tributacaoRegular' }]), 'REG-022');
    }
    this.#validarNomenclatura(item, cltr, data, tipoDfe);
    let cltrIs = null;
    let tratIs = null;
    if (item.impostoSeletivo) {
      this.#validarCst(item.impostoSeletivo.cst, TRIBUTO.IS, data, 'Imposto Seletivo');
      cltrIs = this.#buscarClassificacao(item.impostoSeletivo.cClassTrib, TRIBUTO.IS, data, 'Imposto Seletivo');
      this.#validarCltrCst(cltrIs, item.impostoSeletivo.cst, 'Imposto Seletivo');
    }
    const aliquotaIs = this.#analisarAliquotaImpostoSeletivo(item, data);
    // Java 1.8.0: grupo impostoSeletivo sem incidência não gera mais REG-014; é validado (CST/cClassTrib) e ignorado no cálculo.
    const siglaNorm = tipoDfe ? normalizarSigla(tipoDfe.sigla) : null;
    if (tipoDfe && !IS_APLICAVEL.has(siglaNorm) && aliquotaIs !== null) {
      throw regraCatalogada(validacao('Documento não admite Imposto Seletivo.', [{ field: 'tpDoc' }]), 'REG-032', 'impostoSeletivo');
    }
    const ano = Number(data.slice(0, 4));
    if (aliquotaIs === null && ano >= ANO_MIN_ALIQUOTAS_NOMINAIS && this.#existeIncidenciaIs(item, data)) {
      if (!item.impostoSeletivo) {
        throw regraCatalogada(validacao('Imposto Seletivo exigido pela nomenclatura e não informado.', [{ field: 'impostoSeletivo' }]), 'REG-013');
      }
      throw regraCatalogada(validacao('Alíquota do Imposto Seletivo não informada nem definida em lei para a data.', [{ field: 'aliquotasNominais.impostoSeletivo' }]), 'REG-035');
    }
    if (aliquotaIs !== null) {
      if (!item.impostoSeletivo) {
        throw regraCatalogada(validacao('Imposto Seletivo exigido pela nomenclatura e não informado.', [{ field: 'impostoSeletivo' }]), 'REG-013');
      }
      this.#validarQuantidadeEUnidade(item, aliquotaIs);
      tratIs = this.#buscarTratamento(cltrIs.id, data);
    }
    return { cbsIbs: trat, impostoSeletivo: tratIs, cbsIbsDesoneracao: tratDesoneracao, aliquotaImpostoSeletivo: aliquotaIs, temDesoneracao };
  }

  #validarCltrCst(cltr, cst, nome) {
    if (cltr.cst !== String(cst ?? '').trim()) {
      throw regraCatalogada(validacao(`Classificação ${cltr.codigo} não vinculada à situação ${cst} (${nome}).`, [{ field: 'cClassTrib' }]), 'REG-006');
    }
  }

  // ─────────────────── Nomenclatura (NCM/NBS aplicável) ───────────────────

  #temAnexoNcm(idCltr, data) {
    return this.ncmAplicaveis.some(([, , cltr, ini, fim]) => cltr === idCltr && vigente(ini, fim, data));
  }

  #temAnexoNbs(idCltr, data) {
    return this.nbsAplicaveis.some(([, , cltr, ini, fim]) => cltr === idCltr && vigente(ini, fim, data));
  }

  #temAplicavel(linhas, excecoes, nomenclatura, idCltr, data) {
    const aplicaveis = linhas.filter(([id, cd, cltr, ini, fim]) =>
      cltr === idCltr && vigente(ini, fim, data) && nomenclatura.startsWith(cd));
    return aplicaveis.some(a => {
      const excluido = excecoes.some(([ecd, ref, eini, efim]) =>
        ref === a[0] && vigente(eini, efim, data) &&
        (nomenclatura.startsWith(ecd) || a[1].startsWith(ecd)) &&
        !linhas.some(([id2, cd2, cltr2, ini2, fim2]) =>
          id2 !== a[0] && cltr2 === idCltr && vigente(ini2, fim2, data) && nomenclatura.startsWith(cd2)));
      return !excluido;
    });
  }

  #criticarNcm(ncm, idCltr, codigo, data, tributos) {
    if (!this.#temAnexoNcm(idCltr, data)) return;
    if (!this.#temAplicavel(this.ncmAplicaveis, this.excecoesNcm, ncm, idCltr, data)) {
      throw regraCatalogada(validacao(`NCM ${ncm} não vinculada à classificação ${codigo} (${tributos}).`, [{ field: 'ncm' }]), 'REG-011');
    }
  }

  #criticarNbs(nbs, idCltr, codigo, data, tributos) {
    if (!this.#temAnexoNbs(idCltr, data)) return;
    if (!this.#temAplicavel(this.nbsAplicaveis, this.excecoesNbs, nbs, idCltr, data)) {
      throw regraCatalogada(validacao(`NBS ${nbs} não vinculada à classificação ${codigo} (${tributos}).`, [{ field: 'nbs' }]), 'REG-012');
    }
  }

  #validarAplicavel(nomenclatura, tipo, idCltr, codigo, data, tributos) {
    const completo = String(nomenclatura).length === (tipo === 'ncm' ? 8 : 9);
    const temAnexo = tipo === 'ncm' ? this.#temAnexoNcm(idCltr, data) : this.#temAnexoNbs(idCltr, data);
    if (temAnexo && !completo) {
      throw regraCatalogada(validacao(`Informe o código ${tipo.toUpperCase()} completo para a classificação ${codigo}.`, [{ field: tipo }]), tipo === 'ncm' ? 'REG-015' : 'REG-016');
    }
    if (completo) {
      if (tipo === 'ncm') this.#criticarNcm(nomenclatura, idCltr, codigo, data, tributos);
      else this.#criticarNbs(nomenclatura, idCltr, codigo, data, tributos);
    }
  }

  #determinarNomenclatura(siglaNorm, cltr, data) {
    const compativel = this.tiposDfeClassificacao.some(([cl, tpdf, ini, fim]) =>
      cl === cltr.id && vigente(ini, fim, data) &&
      this.tiposDfe.some(t => t[0] === tpdf && normalizarSigla(t[1]) === siglaNorm));
    if (!compativel) return 'SEM';
    const ncmA = this.#temAnexoNcm(cltr.id, data);
    const nbsA = this.#temAnexoNbs(cltr.id, data);
    if (EXCECAO_NOMENCLATURA.has(cltr.codigo)) {
      if (siglaNorm === 'NFE' || siglaNorm === 'NFCE') return 'EXCECAO_NCM';
      if (siglaNorm === 'NFSE') return 'EXCECAO_NBS';
      return 'SEM';
    }
    if (NCM_APLICAVEL.has(siglaNorm) && !NBS_APLICAVEL.has(siglaNorm)) {
      return ncmA ? 'NCM' : 'SEM';
    }
    if (NBS_APLICAVEL.has(siglaNorm)) {
      if (ncmA && nbsA) return 'MISTO';
      if (ncmA) return 'NCM';
      if (nbsA) return 'NBS';
      return 'SEM';
    }
    return 'SEM';
  }

  #validarNomenclatura(item, cltr, data, tipoDfe) {
    const { ncm, nbs } = item;
    const ncmOk = !branco(ncm) ? String(ncm).trim() : null;
    const nbsOk = !branco(nbs) ? String(nbs).trim() : null;
    const tributos = 'CBS e IBS';
    if (!tipoDfe) {
      if (!ncmOk && !nbsOk) {
        this.#validarAplicavel(ncmOk ?? '', 'ncm', cltr.id, cltr.codigo, data, tributos);
        this.#validarAplicavel(nbsOk ?? '', 'nbs', cltr.id, cltr.codigo, data, tributos);
      } else if (ncmOk && !nbsOk) {
        this.#validarAplicavel(ncmOk, 'ncm', cltr.id, cltr.codigo, data, tributos);
      } else if (nbsOk && !ncmOk) {
        this.#validarAplicavel(nbsOk, 'nbs', cltr.id, cltr.codigo, data, tributos);
      }
      return;
    }
    const sigla = normalizarSigla(tipoDfe.sigla);
    const resultado = this.#determinarNomenclatura(sigla, cltr, data);
    const exigirCompleto = (valor, tipo) => {
      if (String(valor ?? '').length !== (tipo === 'ncm' ? 8 : 9)) {
        throw regraCatalogada(validacao(`Informe o código ${tipo.toUpperCase()} completo.`, [{ field: tipo }]), tipo === 'ncm' ? 'REG-015' : 'REG-016');
      }
    };
    switch (resultado) {
      case 'NCM':
      case 'EXCECAO_NCM':
        if (nbsOk) throw regraCatalogada(validacao('NBS incompatível com o tipo de documento.', [{ field: 'nbs' }]), 'REG-030');
        exigirCompleto(ncmOk, 'ncm');
        this.#criticarNcm(ncmOk, cltr.id, cltr.codigo, data, tributos);
        break;
      case 'NBS':
      case 'EXCECAO_NBS':
        if (ncmOk) throw regraCatalogada(validacao('NCM incompatível com o tipo de documento.', [{ field: 'ncm' }]), 'REG-030');
        exigirCompleto(nbsOk, 'nbs');
        this.#criticarNbs(nbsOk, cltr.id, cltr.codigo, data, tributos);
        break;
      case 'MISTO':
        if (ncmOk) {
          exigirCompleto(ncmOk, 'ncm');
          this.#criticarNcm(ncmOk, cltr.id, cltr.codigo, data, tributos);
        } else if (nbsOk) {
          exigirCompleto(nbsOk, 'nbs');
          this.#criticarNbs(nbsOk, cltr.id, cltr.codigo, data, tributos);
        } else {
          throw regraCatalogada(validacao(`Nomenclatura obrigatória para a classificação ${cltr.codigo}.`, [{ field: 'ncm' }, { field: 'nbs' }]), 'REG-033');
        }
        break;
      default: // SEM
        if (!ncmOk && !nbsOk) return;
        if (TRIO_RIGIDO.has(sigla)) {
          if (sigla === 'NFSE' && ncmOk) throw regraCatalogada(validacao('NCM incompatível com o tipo de documento.', [{ field: 'ncm' }]), 'REG-030');
          if (sigla !== 'NFSE' && nbsOk) throw regraCatalogada(validacao('NBS incompatível com o tipo de documento.', [{ field: 'nbs' }]), 'REG-030');
          return;
        }
        // Modo PERMISSIVO: se há anexo, critica o valor informado.
        if (ncmOk) this.#validarAplicavel(ncmOk, 'ncm', cltr.id, cltr.codigo, data, tributos);
        else this.#validarAplicavel(nbsOk, 'nbs', cltr.id, cltr.codigo, data, tributos);
    }
  }

  // ───────────────────── Alíquotas de referência e por nomenclatura ─────────────────────

  #aliquotaReferencia(idTributo, data) {
    const r = this.aliquotasReferencia.find(([, valor, tbto, ini, fim]) => tbto === idTributo && vigente(ini, fim, data));
    if (!r) throw naoEncontrado('Alíquota de referência não encontrada para a data.', 'CAL-003');
    return Dec.of(r[1]);
  }

  #aliquotaPadrao(idTributo, codigoUf, municipio, data) {
    const ref = this.aliquotasReferencia.find(([id, valor, tbto, ini, fim]) => tbto === idTributo && vigente(ini, fim, data));
    if (!ref) throw naoEncontrado('Alíquota não encontrada para tributo/UF/município e data.', 'CAL-001');
    const padrao = this.aliquotasPadrao.find(([alre, , muni, uf, , ini, fim]) =>
      alre === ref[0] && vigente(ini, fim, data) &&
      (municipio === null ? muni === null : muni === municipio) &&
      (codigoUf === null ? uf === null : uf === codigoUf));
    // AliquotaResultadoDTO.valorAplicavel: alíquota padrão ou a de referência.
    return Dec.of(padrao ? padrao[1] : ref[1]);
  }

  #valorAdValorem(id) {
    const a = this.aliquotasAdValorem.find(([aid]) => aid === id);
    return a ? { valor: Dec.of(a[1]), unidadeMedida: null, tbto: a[2], ini: a[3], fim: a[4], cltr: a[5] } : null;
  }

  #valorAdRem(id) {
    const a = this.aliquotasAdRem.find(([aid]) => aid === id);
    return a ? { valor: Dec.of(a[1]), unidadeMedida: a[2], tbto: a[3], ini: a[4], fim: a[5] } : null;
  }

  #aliquotaPorPrefixo(linhas, excecoes, resolver, nomenclatura, idTributo, data) {
    const candidatas = linhas.filter(([id, cd, refId, ini, fim]) => {
      if (!nomenclatura.startsWith(cd) || !vigente(ini, fim, data)) return false;
      const a = resolver(refId);
      if (!a || a.tbto !== idTributo || !vigente(a.ini, a.fim, data)) return false;
      const exc = excecoes.some(([ecd, ref, eini, efim]) =>
        ref === id && vigente(eini, efim, data) && (nomenclatura.startsWith(ecd) || cd.startsWith(ecd)));
      return !exc;
    });
    if (!candidatas.length) return null;
    candidatas.sort((a, b) => b[1].length - a[1].length);
    const aliq = resolver(candidatas[0][2]);
    return aliq ? { valor: aliq.valor, unidadeMedida: aliq.unidadeMedida } : null;
  }

  #existeNcmAdValorem(ncm, data) {
    if (!this.#existeNcm(ncm, data)) return false;
    return this.#aliquotaPorPrefixo(this.aliquotasAdValoremProduto, this.excecoesAdValoremProduto,
      id => this.#valorAdValorem(id), ncm, TRIBUTO.IS, data) !== null;
  }

  #existeNbsAdValorem(nbs, data) {
    return this.#aliquotaPorPrefixo(this.aliquotasAdValoremServico, this.excecoesAdValoremServico,
      id => this.#valorAdValorem(id), nbs, TRIBUTO.IS, data) !== null;
  }

  #aliquotaFixa(idTributo, idCltr, data) {
    const a = this.aliquotasAdValorem.find(([, , tbto, ini, fim, cltr]) =>
      tbto === idTributo && cltr === idCltr && vigente(ini, fim, data));
    return a ? Dec.of(a[1]) : null;
  }

  #aliquotaUniformeSetorial(nbs, idTributo, idCltr, data) {
    // Filtra ad-valorem de serviço pela NBS e pela classificação ligada à alíquota.
    const linhas = this.aliquotasAdValoremServico.filter(([id, cd, refId, ini, fim]) => {
      if (!nbs || !nbs.startsWith(cd) || !vigente(ini, fim, data)) return false;
      const a = this.aliquotasAdValorem.find(([aid, , tbto, aini, afim, cltr]) =>
        aid === refId && tbto === idTributo && cltr === idCltr && vigente(aini, afim, data));
      if (!a) return false;
      return !this.excecoesAdValoremServico.some(([ecd, ref, eini, efim]) =>
        ref === id && vigente(eini, efim, data) && (nbs.startsWith(ecd) || cd.startsWith(ecd)));
    });
    if (linhas.length) {
      linhas.sort((a, b) => b[1].length - a[1].length);
      const a = this.aliquotasAdValorem.find(([aid]) => aid === linhas[0][2]);
      return Dec.of(a[1]);
    }
    const fixa = this.#aliquotaFixa(idTributo, idCltr, data);
    if (fixa === null) throw regraCatalogada(validacao('Alíquota uniforme setorial não encontrada para a data.', [{ field: 'nbs' }]), 'CAL-001');
    return fixa;
  }

  #existeIncidenciaIs(item, data) {
    const ncm = item.ncm, nbs = item.nbs;
    if (!branco(ncm) && String(ncm).length === 8) {
      return this.#existeNcmAdValorem(String(ncm), data)
        || this.#aliquotaPorPrefixo(this.aliquotasAdRemProduto, this.excecoesAdRemProduto,
          id => this.#valorAdRem(id), String(ncm), TRIBUTO.IS, data) !== null;
    }
    if (!branco(nbs) && String(nbs).length === 9) {
      return this.#existeNbsAdValorem(String(nbs), data);
    }
    return false;
  }

  #analisarAliquotaImpostoSeletivo(item, data) {
    const informadas = item.impostoSeletivo ? item.aliquotasNominais?.impostoSeletivo : null;
    const adRemInformada = informadas?.adRem != null;
    if (adRemInformada && branco(item.impostoSeletivo?.unidade)) {
      throw validacao('A unidade de medida do Imposto Seletivo deve ser informada quando a alíquota ad rem é informada pelo usuário', [{ field: 'impostoSeletivo.unidade' }]);
    }
    let adValorem = informadas?.adValorem != null ? Dec.of(informadas.adValorem) : null;
    let adRem = informadas?.adRem != null ? Dec.of(informadas.adRem) : null;
    let unidadeMedida = adRem !== null ? item.impostoSeletivo?.unidade : null;
    const ncm = branco(item.ncm) ? null : String(item.ncm).trim();
    const nbs = branco(item.nbs) ? null : String(item.nbs).trim();
    if (ncm && ncm.length === 8) {
      if (adValorem === null) {
        const banco = this.#aliquotaPorPrefixo(this.aliquotasAdValoremProduto, this.excecoesAdValoremProduto,
          id => this.#valorAdValorem(id), ncm, TRIBUTO.IS, data);
        if (banco) adValorem = banco.valor;
      }
      if (adRem === null) {
        const banco = this.#aliquotaPorPrefixo(this.aliquotasAdRemProduto, this.excecoesAdRemProduto,
          id => this.#valorAdRem(id), ncm, TRIBUTO.IS, data);
        if (banco) { adRem = banco.valor; unidadeMedida = banco.unidadeMedida; }
      }
    } else if (nbs && nbs.length === 9) {
      if (adValorem === null) {
        const banco = this.#aliquotaPorPrefixo(this.aliquotasAdValoremServico, this.excecoesAdValoremServico,
          id => this.#valorAdValorem(id), nbs, TRIBUTO.IS, data);
        if (banco) adValorem = banco.valor;
      }
    }
    if (adValorem !== null || adRem !== null) {
      return { aliquotaAdValorem: adValorem, aliquotaAdRem: adRem, unidadeMedida };
    }
    return null;
  }

  #validarQuantidadeEUnidade(item, aliquotaIs) {
    if (aliquotaIs.aliquotaAdRem !== null && item.impostoSeletivo) {
      if (item.impostoSeletivo.quantidade === null) {
        throw validacao('A quantidade do Imposto Seletivo deve ser informada para alíquota ad rem', [{ field: 'impostoSeletivo.quantidade' }]);
      }
      if (item.impostoSeletivo.quantidade.signum() <= 0) {
        throw validacao('A quantidade do Imposto Seletivo deve ser maior do que zero para alíquota ad rem', [{ field: 'impostoSeletivo.quantidade' }]);
      }
      if (branco(item.impostoSeletivo.unidade)) {
        throw validacao('A unidade de medida do Imposto Seletivo deve ser informada para alíquota ad rem', [{ field: 'impostoSeletivo.unidade' }]);
      }
    }
    if (item.quantidade !== null && item.quantidade.signum() <= 0) {
      throw validacao('A quantidade do item deve ser maior do que zero', [{ field: 'quantidade' }]);
    }
  }

  // ───────────────────────────── Cálculo ─────────────────────────────

  #calcular(item, modelo, data, codigoUf, codigoMunicipio, tpEnteGov, pRedutor) {
    const trat = modelo.temDesoneracao ? modelo.cbsIbsDesoneracao : modelo.cbsIbs;
    let impostoSeletivo = null;
    if (modelo.impostoSeletivo) {
      impostoSeletivo = this.#calcularImpostoSeletivo(item, modelo.impostoSeletivo, modelo.aliquotaImpostoSeletivo);
      if (this.memoriaCalculoHabilitada) {
        impostoSeletivo.memoriaCalculo = this.#memoriaIs(modelo.impostoSeletivo, impostoSeletivo, item.impostoSeletivo, data);
      }
    }
    let cbs = null, ibsUF = null, ibsMun = null, memoria = null;
    if (modelo.cbsIbs) {
      const isCalculado = impostoSeletivo ? Dec.of(impostoSeletivo.vIS) : Dec.ZERO;
      cbs = this.#calcularCbsIbs(TRIBUTO.CBS, null, null, item, modelo.cbsIbs, isCalculado, modelo.temDesoneracao, data, tpEnteGov, pRedutor);
      const nbsOk = !branco(item.nbs);
      const nominais = item.aliquotasNominais;
      const calcUF = this.calculoIbsHabilitado || nbsOk || nominais?.ibsEstadual != null;
      const calcMun = this.calculoIbsHabilitado || nbsOk || nominais?.ibsMunicipal != null;
      if (calcUF) ibsUF = this.#calcularCbsIbs(TRIBUTO.IBS_UF, codigoUf, null, item, modelo.cbsIbs, isCalculado, modelo.temDesoneracao, data, tpEnteGov, pRedutor);
      if (calcMun) ibsMun = this.#calcularCbsIbs(TRIBUTO.IBS_MUN, null, codigoMunicipio, item, modelo.cbsIbs, isCalculado, modelo.temDesoneracao, data, tpEnteGov, pRedutor);
      memoria = {
        cbs: this.#memoriaCbsIbs(trat, cbs, item, data),
        ibsUF: calcUF ? this.#memoriaCbsIbs(trat, ibsUF, item, data) : null,
        ibsMun: calcMun ? this.#memoriaCbsIbs(trat, ibsMun, item, data) : null,
      };
    }
    const ibsCbs = this.#montarIbsCbs(item, cbs, ibsUF, ibsMun, tpEnteGov, data);
    if (ibsCbs) ibsCbs.memoriaCalculo = memoria;
    return { IS: impostoSeletivo, IBSCBS: ibsCbs };
  }

  #variaveisBase(map) {
    const v = new Map();
    for (const [k, val] of Object.entries(map)) v.set(k, val ?? Dec.ZERO);
    return v;
  }

  #calcularCbsIbs(idTributo, codigoUf, codigoMunicipio, item, trat, impostoSeletivoCalculado, temDesoneracao, data, tpEnteGov, pRedutorCompraGov) {
    const tt = this.tratamentos.find(row => row[0] === trat.idTratamentoTributario);
    const cltr = this.classificacoes.find(row => row[0] === trat.idClassificacaoTributaria);
    const cltrInfo = {
      id: cltr[0], codigo: cltr[1], tipoAliquota: cltr[3],
      gMonoPadrao: !!cltr[5], gMonoReten: !!cltr[6], gMonoRet: !!cltr[7], gMonoDif: !!cltr[8],
      inGrupoReducao: !!this.situacoes.find(([sid]) => sid === cltr[2])?.[6],
    };
    const tratamento = {
      expressaoAliquota: tt[8], expressaoAliquotaEfetiva: tt[9], expressaoBaseCalculo: tt[10],
      expressaoTributoCalculado: tt[11], expressaoTributoDevido: tt[12],
      expressaoPercentualDiferimento: tt[13], expressaoValorDiferimento: tt[14],
      possuiPercentualReducao: !!tt[4], possuiAjuste: !!tt[5], possuiRedutor: !!tt[6], possuiMonofasia: !!tt[7],
    };
    const situacao = this.#situacao(String(item.cst ?? '').trim(), idTributo, data);
    let cst = null, cClassTrib = null;
    if (temDesoneracao) {
      cst = item.tributacaoRegular.cst;
      cClassTrib = item.tributacaoRegular.cClassTrib;
    }
    // ErroFaltaImplementacaoException estende ValidacaoException no Java: 422 com CAL-007 (Teste_validacao_22).
    if (tratamento.possuiAjuste) throw regraCatalogada(erro(`Classificação tributária ${cltrInfo.codigo} em desenvolvimento: ajuste não implementado.`, 422, 'NOT_IMPLEMENTED'), 'CAL-007', 'cClassTrib');
    let valorPercentualReducao = null;
    if (tratamento.possuiPercentualReducao) {
      const p = this.percentuaisReducao.find(([cl, tbto, , ini, fim]) =>
        cl === cltrInfo.id && tbto === idTributo && vigente(ini, fim, data));
      if (!p) throw naoEncontrado('Percentual de redução não encontrado para a classificação e data.', 'CAL-010');
      valorPercentualReducao = percentualParaFracao(Dec.of(p[2]));
    }
    const tipoAliquota = cltrInfo.codigo === '510001' ? 'Padrão' : cltrInfo.tipoAliquota;
    const nominais = item.aliquotasNominais;
    const aliquotaInformada = nominais ? (idTributo === TRIBUTO.CBS ? nominais.cbs
      : idTributo === TRIBUTO.IBS_UF ? nominais.ibsEstadual : nominais.ibsMunicipal) : null;
    let valorAliquota = null, valorAliquotaAdValorem = null, valorAliquotaAdRem = null;
    let valorAliquotaAdRemPrincipal = null, valorAliquotaAdRemSecundaria = null;
    let variacaoPontoPercentual = null, pBio = null, pDif = null;
    let aliquotaInformadaAplicada = false, aliquotaDivididaPorCem = false;
    switch (tipoAliquota) {
      case 'Padrão':
        if (aliquotaInformada != null) { valorAliquota = percentualParaFracao(Dec.of(aliquotaInformada)); aliquotaInformadaAplicada = true; }
        else valorAliquota = percentualParaFracao(this.#aliquotaPadrao(idTributo, codigoUf, codigoMunicipio, data));
        aliquotaDivididaPorCem = true;
        break;
      case 'Uniforme nacional (referência)':
        if (aliquotaInformada != null) { valorAliquota = percentualParaFracao(Dec.of(aliquotaInformada)); aliquotaInformadaAplicada = true; }
        else valorAliquota = percentualParaFracao(this.#aliquotaReferencia(idTributo, data));
        aliquotaDivididaPorCem = true;
        break;
      case 'Uniforme setorial':
        if (tratamento.possuiMonofasia) {
          valorAliquotaAdRemPrincipal = MONO.ALIQUOTA_GASOLINA_TIPO_A;
          valorAliquotaAdRemSecundaria = MONO.ALIQUOTA_EAC;
          pBio = percentualParaFracao(MONO.PBIO);
          pDif = percentualParaFracao(MONO.PDIF);
          variacaoPontoPercentual = MONO.VARIACAO_EAC;
        } else {
          if (aliquotaInformada != null) { valorAliquota = percentualParaFracao(Dec.of(aliquotaInformada)); aliquotaInformadaAplicada = true; }
          else valorAliquota = percentualParaFracao(this.#aliquotaUniformeSetorial(item.nbs ? String(item.nbs).trim() : null, idTributo, cltrInfo.id, data));
          aliquotaDivididaPorCem = true;
        }
        break;
      case 'Fixa':
        if (aliquotaInformada != null) { valorAliquota = percentualParaFracao(Dec.of(aliquotaInformada)); aliquotaInformadaAplicada = true; }
        else {
          const fixa = this.#aliquotaFixa(idTributo, cltrInfo.id, data);
          if (fixa === null) throw regraCatalogada(validacao('Alíquota fixa não encontrada para a data.', [{ field: 'cClassTrib' }]), 'CAL-001');
          valorAliquota = percentualParaFracao(fixa);
        }
        aliquotaDivididaPorCem = true;
        break;
      case 'Sem alíquota':
        if (aliquotaInformada != null) { valorAliquota = percentualParaFracao(Dec.of(aliquotaInformada)); aliquotaInformadaAplicada = true; aliquotaDivididaPorCem = true; }
        else valorAliquota = Dec.ZERO;
        break;
      case 'Alíquotas Combinadas (Ad Valorem e Ad Rem)':
        break;
      default:
        throw validacao(`Tipo de alíquota desconhecido: ${tipoAliquota}`, [{ field: 'cClassTrib' }]);
    }
    const baseCalculoInformada = item.baseCalculo;
    const quantidade = item.quantidade;
    const impostoSeletivoInformado = item.impostoSeletivo?.impostoInformado ?? null;
    const base = {
      quantidade, baseCalculoInformada, impostoSeletivoInformado, impostoSeletivoCalculado,
      percentualReducao: valorPercentualReducao,
      aliquotaPadraoOuReferencia: null, aliquotaReferencia: null,
      aliquotaAdValorem: valorAliquotaAdValorem, aliquotaAdRem: valorAliquotaAdRem,
      ajuste: null, redutor: null,
      aliquotaAdRemPrincipal: valorAliquotaAdRemPrincipal,
      aliquotaAdRemSecundaria: valorAliquotaAdRemSecundaria,
      variacaoPontoPercentual, pBio, percentualDiferimento: pDif,
    };
    let resultadoAliquota = null;
    if (aliquotaInformadaAplicada && !/\baliquota\b/.test(tratamento.expressaoAliquota ?? '')) {
      resultadoAliquota = valorAliquota;
    } else if (!branco(tratamento.expressaoAliquota)) {
      resultadoAliquota = this.#avaliar(tratamento.expressaoAliquota, { ...base, aliquota: valorAliquota });
    }
    if (aliquotaDivididaPorCem) resultadoAliquota = publicarAliquota(resultadoAliquota);
    let resultadoAliquotaEfetiva = null;
    if (!branco(tratamento.expressaoAliquotaEfetiva)) {
      resultadoAliquotaEfetiva = this.#avaliar(tratamento.expressaoAliquotaEfetiva, {
        ...base, aliquota: resultadoAliquota, pRedutorCompraGov,
      });
      if (aliquotaDivididaPorCem) resultadoAliquotaEfetiva = publicarAliquota(resultadoAliquotaEfetiva);
    }
    let resultadoBaseCalculo = this.#avaliar(tratamento.expressaoBaseCalculo, {
      ...base, aliquota: resultadoAliquota, aliquotaEfetiva: resultadoAliquotaEfetiva,
    });
    if (!tratamento.possuiMonofasia) resultadoBaseCalculo = arredondarValorFiscal(resultadoBaseCalculo);
    if (resultadoBaseCalculo.signum() < 0) resultadoBaseCalculo = Dec.ZERO;
    const tributoCalculadoExato = this.#avaliar(tratamento.expressaoTributoCalculado, {
      ...base, baseCalculo: resultadoBaseCalculo, aliquota: resultadoAliquota, aliquotaEfetiva: resultadoAliquotaEfetiva,
    });
    const resultadoTributoCalculado = arredondarValorFiscal(tributoCalculadoExato);
    let resultadoTributoDevido = null;
    if (!branco(tratamento.expressaoTributoDevido)) {
      resultadoTributoDevido = arredondarValorFiscal(this.#avaliar(tratamento.expressaoTributoDevido, {
        ...base, tributoCalculado: resultadoTributoCalculado, baseCalculo: resultadoBaseCalculo,
        aliquota: resultadoAliquota, aliquotaEfetiva: resultadoAliquotaEfetiva,
      }));
    }
    let resultadoPercentualDiferimento = null, resultadoValorDiferimento = null;
    if (!branco(tratamento.expressaoPercentualDiferimento) && !branco(tratamento.expressaoValorDiferimento)) {
      resultadoPercentualDiferimento = publicarAliquota(this.#avaliar(tratamento.expressaoPercentualDiferimento, {
        ...base, tributoCalculado: resultadoTributoCalculado, baseCalculo: resultadoBaseCalculo,
        aliquota: resultadoAliquota, aliquotaEfetiva: resultadoAliquotaEfetiva,
      }));
      resultadoValorDiferimento = arredondarValorFiscal(this.#avaliar(tratamento.expressaoValorDiferimento, {
        ...base, percentualDiferimento: resultadoPercentualDiferimento, tributoCalculado: tributoCalculadoExato,
        baseCalculo: resultadoBaseCalculo, aliquota: resultadoAliquota, aliquotaEfetiva: resultadoAliquotaEfetiva,
      }));
      resultadoTributoDevido = resultadoTributoCalculado.subtract(resultadoValorDiferimento);
      if (resultadoTributoDevido.signum() < 0) resultadoTributoDevido = Dec.ZERO;
    }
    if (!situacao?.inGrupoIbsCbs) return null;
    const saida = {
      grupoReducao: (!cltrInfo.inGrupoReducao || (temDesoneracao && tpEnteGov === null)) ? null
        : this.#grupoReducao(cltrInfo, resultadoAliquotaEfetiva, valorPercentualReducao, aliquotaDivididaPorCem),
      compraGovernamental: tpEnteGov === null ? null
        : compraGovSaida(idTributo, resultadoAliquotaEfetiva, resultadoTributoDevido),
      tributacaoRegular: temDesoneracao
        ? this.#grupoDesoneracao(cst, cClassTrib, resultadoBaseCalculo, resultadoAliquota, valorPercentualReducao ?? Dec.ZERO, aliquotaDivididaPorCem, tratamento.possuiPercentualReducao)
        : null,
      grupoDiferimento: resultadoValorDiferimento === null || resultadoPercentualDiferimento === null ? null
        : { vDif: resultadoValorDiferimento, pDif: resultadoPercentualDiferimento.movePointRight(2) },
      grupoMonofasia: this.#grupoMonofasia(cltrInfo, quantidade, resultadoAliquota, resultadoAliquotaEfetiva, resultadoTributoCalculado, resultadoTributoDevido, variacaoPontoPercentual),
      tributoCalculado: temDesoneracao ? Dec.ZERO : resultadoTributoCalculado,
      tributoDevido: temDesoneracao ? Dec.ZERO : resultadoTributoDevido,
      aliquota: temDesoneracao ? Dec.ZERO : (aliquotaDivididaPorCem && resultadoAliquota !== null ? resultadoAliquota.movePointRight(2) : resultadoAliquota),
      baseCalculo: resultadoBaseCalculo,
      quantidade,
    };
    return saida;
  }

  #avaliar(expressao, vars) {
    try {
      return avaliarExpressao(expressao, this.#variaveisBase(vars));
    } catch (e) {
      if (e instanceof ErroExpressao || e instanceof RangeError) throw interno(`Erro ao avaliar expressão de tratamento: ${e.message}`);
      throw e;
    }
  }

  #grupoReducao(cltr, aliquotaEfetiva, percentualReducao, divididaPorCem) {
    if (percentualReducao === null || aliquotaEfetiva === null || !cltr.inGrupoReducao) return null;
    return {
      pRedAliq: percentualReducao.movePointRight(2),
      pAliqEfet: divididaPorCem ? aliquotaEfetiva.movePointRight(2) : aliquotaEfetiva,
    };
  }

  #grupoDesoneracao(cst, cClassTrib, baseCalculo, aliquota, percentualReducao, divididaPorCem, possuiReducao) {
    let aliquotaEfetiva = aliquota;
    if (possuiReducao && percentualReducao !== null) {
      aliquotaEfetiva = aliquota.multiply(Dec.UM.subtract(percentualReducao));
    }
    if (divididaPorCem) aliquotaEfetiva = publicarAliquota(aliquotaEfetiva);
    const tributoDevido = arredondarValorFiscal(baseCalculo.multiply(aliquotaEfetiva));
    return {
      cst, cClassTrib, baseCalculo,
      aliquotaEfetiva: divididaPorCem ? aliquotaEfetiva.movePointRight(2) : aliquotaEfetiva,
      tributoDevido,
    };
  }

  #grupoMonofasia(cltr, quantidade, aliqPrincipal, aliqSecundaria, tributoCalculado, tributoDevido, variacaoPontoPercentual) {
    const etapa = (q, aliq, valor) => ({ quantidade: q, aliquotaAdRem: arredondarAliquotaPublicada(aliq), valor });
    const fatorBio = percentualParaFracao(MONO.PBIO);
    const padrao = cltr.gMonoPadrao ? etapa(
      !cltr.gMonoRet ? quantidade : percentualParaFracao(quantidade.multiply(variacaoPontoPercentual)),
      !cltr.gMonoRet ? aliqPrincipal : aliqSecundaria, tributoCalculado) : null;
    const reten = cltr.gMonoReten ? etapa(quantidade.multiply(fatorBio), aliqSecundaria, tributoDevido) : null;
    const ret = cltr.gMonoRet ? etapa(quantidade, aliqPrincipal, tributoDevido) : null;
    const dif = cltr.gMonoDif ? {
      percentualDiferimento: arredondarAliquotaPublicada(fracaoParaPercentual(tributoCalculado.subtract(tributoDevido).divide(tributoCalculado))),
      valorDiferimento: tributoCalculado.subtract(tributoDevido),
    } : null;
    if (!padrao && !reten && !ret && !dif) return null;
    return { tributoMonofasico: padrao, tributoSujeitoRetencao: reten, tributoRetido: ret, tributoDiferido: dif };
  }

  #calcularImpostoSeletivo(item, trat, aliquotaIs) {
    const tt = this.tratamentos.find(row => row[0] === trat.idTratamentoTributario);
    const is = item.impostoSeletivo;
    let valorAdValorem = arredondarAliquotaPublicada(aliquotaIs.aliquotaAdValorem);
    if (valorAdValorem !== null) valorAdValorem = percentualParaFracao(valorAdValorem);
    const valorAdRem = arredondarAliquotaPublicada(aliquotaIs.aliquotaAdRem);
    const base = {
      quantidade: is.quantidade, baseCalculoInformada: is.baseCalculo,
      impostoSeletivoInformado: is.impostoInformado, impostoSeletivoCalculado: Dec.ZERO,
      percentualReducao: null, aliquotaPadraoOuReferencia: null, aliquotaReferencia: null,
      aliquotaAdValorem: valorAdValorem, aliquotaAdRem: valorAdRem, ajuste: null, redutor: null,
    };
    const resultadoBase = arredondarValorFiscal(this.#avaliar(tt[10], { ...base, aliquota: null, aliquotaEfetiva: null }));
    const calculado = arredondarValorFiscal(this.#avaliar(tt[11], { ...base, aliquota: null, aliquotaEfetiva: null, baseCalculo: resultadoBase }));
    let devido = null;
    if (!branco(tt[12])) {
      devido = arredondarValorFiscal(this.#avaliar(tt[12], {
        ...base, tributoCalculado: calculado, baseCalculo: resultadoBase, aliquota: null, aliquotaEfetiva: null,
      }));
    }
    return {
      CSTIS: is.cst, cClassTribIS: is.cClassTrib,
      qTrib: is.quantidade?.toNumber() ?? null, uTrib: is.unidade ?? null,
      vIS: num(devido), pIS: valorAdValorem === null ? null : fracaoParaPercentual(valorAdValorem).toNumber(),
      pISEspec: valorAdRem?.toNumber() ?? null, adRemIS: valorAdRem?.toNumber() ?? null,
      vBCIS: num(resultadoBase), memoriaCalculo: null,
    };
  }

  // ─────────────────────── Montagem dos grupos ROC ───────────────────────

  #montarIbsCbs(item, cbs, ibsUF, ibsMun, tpEnteGov, data) {
    const monofasia = this.#montarMonofasia(cbs, ibsUF, ibsMun);
    const gIBSCBS = monofasia === null ? this.#montarGIBSCBS(cbs, ibsUF, ibsMun, tpEnteGov, data) : null;
    // CalculoTributoService.getIBSCBS sempre emite CST e cClassTrib, mesmo sem grupo calculado (ex.: CST 400/410).
    return {
      CST: item.cst, cClassTrib: item.cClassTrib,
      gIBSCBS, gIBSCBSMono: monofasia, gTransfCred: null, gAjusteCompet: null,
      gEstornoCred: null, gCredPresOper: null, gCredPresIBSZFM: null,
      memoriaCalculo: null,
    };
  }

  #montarMonofasia(cbs, ibsUF, ibsMun) {
    const etapaIBS = (out, campo) => out?.grupoMonofasia?.[campo] ?? null;
    const monoPadrao = this.#monoPadrao(cbs, ibsUF, ibsMun);
    const monoReten = this.#monoReten(cbs, ibsUF, ibsMun);
    const monoRet = this.#monoRet(cbs, ibsUF, ibsMun);
    const monoDif = this.#monoDif(cbs, ibsUF, ibsMun);
    if (!monoPadrao && !monoReten && !monoRet && !monoDif) return null;
    const vIBSMono = monoPadrao?.vIBSMono ?? Dec.ZERO;
    const vCBSMono = monoPadrao?.vCBSMono ?? Dec.ZERO;
    const vIBSMonoReten = monoReten?.vIBSMonoReten ?? Dec.ZERO;
    const vCBSMonoReten = monoReten?.vCBSMonoReten ?? Dec.ZERO;
    const vIBSMonoDif = monoDif?.vIBSMonoDif ?? Dec.ZERO;
    const vCBSMonoDif = monoDif?.vCBSMonoDif ?? Dec.ZERO;
    return {
      gMonoPadrao: monoPadrao && { qBCMono: num(monoPadrao.q), adRemIBS: num(monoPadrao.adRemIBS), adRemCBS: num(monoPadrao.adRemCBS), vIBSMono: num(monoPadrao.vIBSMono), vCBSMono: num(monoPadrao.vCBSMono) },
      gMonoReten: monoReten && { qBCMonoReten: num(monoReten.q), adRemIBSReten: num(monoReten.adRemIBS), adRemCBSReten: num(monoReten.adRemCBS), vIBSMonoReten: num(monoReten.vIBSMono), vCBSMonoReten: num(monoReten.vCBSMono) },
      gMonoRet: monoRet && { qBCMonoRet: num(monoRet.q), adRemIBSRet: num(monoRet.adRemIBS), adRemCBSRet: num(monoRet.adRemCBS), vIBSMonoRet: num(monoRet.vIBSMono), vCBSMonoRet: num(monoRet.vCBSMono) },
      gMonoDif: monoDif && { pDifIBS: num(monoDif.pIBS), vIBSMonoDif: num(monoDif.vIBS), pDifCBS: num(monoDif.pCBS), vCBSMonoDif: num(monoDif.vCBS) },
      vTotIBSMonoItem: num(vIBSMono.add(vIBSMonoReten).subtract(vIBSMonoDif)),
      vTotCBSMonoItem: num(vCBSMono.add(vCBSMonoReten).subtract(vCBSMonoDif)),
    };
  }

  #monoPadrao(cbs, ibsUF, ibsMun) {
    const c = cbs?.grupoMonofasia?.tributoMonofasico ?? null;
    const u = ibsUF?.grupoMonofasia?.tributoMonofasico ?? null;
    if (!c && !u) return null;
    return { q: u?.quantidade ?? c?.quantidade, adRemIBS: u?.aliquotaAdRem, adRemCBS: c?.aliquotaAdRem, vIBSMono: u?.valor, vCBSMono: c?.valor };
  }

  #monoReten(cbs, ibsUF, ibsMun) {
    const c = cbs?.grupoMonofasia?.tributoSujeitoRetencao ?? null;
    const u = ibsUF?.grupoMonofasia?.tributoSujeitoRetencao ?? null;
    if (!c && !u) return null;
    return { q: u?.quantidade ?? c?.quantidade, adRemIBS: u?.aliquotaAdRem, adRemCBS: c?.aliquotaAdRem, vIBSMono: u?.valor, vCBSMono: c?.valor };
  }

  #monoRet(cbs, ibsUF, ibsMun) {
    const c = cbs?.grupoMonofasia?.tributoRetido ?? null;
    const u = ibsUF?.grupoMonofasia?.tributoRetido ?? null;
    if (!c && !u) return null;
    return { q: u?.quantidade ?? c?.quantidade, adRemIBS: u?.aliquotaAdRem, adRemCBS: c?.aliquotaAdRem, vIBSMono: u?.valor, vCBSMono: c?.valor };
  }

  #monoDif(cbs, ibsUF, ibsMun) {
    const c = cbs?.grupoMonofasia?.tributoDiferido ?? null;
    const u = ibsUF?.grupoMonofasia?.tributoDiferido ?? null;
    if (!c && !u) return null;
    return { pIBS: u?.percentualDiferimento, vIBS: u?.valorDiferimento, pCBS: c?.percentualDiferimento, vCBS: c?.valorDiferimento };
  }

  #montarGIBSCBS(cbs, ibsUF, ibsMun, tpEnteGov, data) {
    if (!cbs && !ibsUF && !ibsMun) return null;
    const vBC = ibsMun?.baseCalculo ?? ibsUF?.baseCalculo ?? cbs?.baseCalculo ?? null;
    const pTransferencia = this.transferenciasCbs.find(([v, ini, fim]) => vigente(ini, fim, data));
    if (!pTransferencia) throw interno('Percentual de transferência de CBS para ente federativo não encontrada.');
    const compraGov = this.#compraGov(cbs, ibsUF, ibsMun);
    const efetiva = compraGov ? this.#compraGovEfetiva(compraGov, tpEnteGov, Dec.of(pTransferencia[0]), data, vBC) : null;
    if (efetiva) {
      this.#trataImpactoCompraGov(cbs, efetiva.pAliqCBS, efetiva.vTribCBS, vBC);
      this.#trataImpactoCompraGov(ibsUF, efetiva.pAliqIBSUF, efetiva.vTribIBSUF, vBC);
      this.#trataImpactoCompraGov(ibsMun, efetiva.pAliqIBSMun, efetiva.vTribIBSMun, vBC);
    }
    const gIBSUF = ibsUF && { pIBSUF: num(ibsUF.aliquota), gDif: difSaida(ibsUF.grupoDiferimento), gDevTrib: null, gRed: redSaida(ibsUF.grupoReducao), vIBSUF: num(ibsUF.tributoDevido) };
    const gIBSMun = ibsMun && { pIBSMun: num(ibsMun.aliquota), gDif: difSaida(ibsMun.grupoDiferimento), gDevTrib: null, gRed: redSaida(ibsMun.grupoReducao), vIBSMun: num(ibsMun.tributoDevido) };
    const vIBS = (gIBSUF ? ibsUF.tributoDevido : Dec.ZERO).add(gIBSMun ? ibsMun.tributoDevido : Dec.ZERO);
    const gCBS = cbs && { pCBS: num(cbs.aliquota), gDif: difSaida(cbs.grupoDiferimento), gDevTrib: null, gRed: redSaida(cbs.grupoReducao), vCBS: num(cbs.tributoDevido) };
    const tribRegular = this.#tributacaoRegular(cbs, ibsUF, ibsMun);
    if (tribRegular && compraGov) {
      compraGov.pAliqCBS = Dec.ZERO; compraGov.vTribCBS = Dec.ZERO;
      compraGov.pAliqIBSUF = Dec.ZERO; compraGov.vTribIBSUF = Dec.ZERO;
      compraGov.pAliqIBSMun = Dec.ZERO; compraGov.vTribIBSMun = Dec.ZERO;
    }
    return { vBC: num(vBC), gIBSUF, gIBSMun, vIBS: num(vIBS), gCBS, gTribRegular: tribRegular, gTribCompraGov: compraGov && compraGovSaidaJson(compraGov) };
  }

  #compraGov(cbs, ibsUF, ibsMun) {
    const p = t => t?.compraGovernamental ?? null;
    const c = p(cbs), u = p(ibsUF), m = p(ibsMun);
    if (c && u && m) {
      return { pAliqCBS: c.pAliqCBS, vTribCBS: c.vTribCBS, pAliqIBSUF: u.pAliqIBSUF, vTribIBSUF: u.vTribIBSUF, pAliqIBSMun: m.pAliqIBSMun, vTribIBSMun: m.vTribIBSMun };
    }
    if (c || u || m) throw interno('Erro ao consolidar valores de compras governamentais. Algum dos tributos não calculou compra governamental.');
    return null;
  }

  #compraGovEfetiva(cg, tpEnteGov, pTransferencia, data, vBC) {
    if (tpEnteGov === null) return null;
    // TributacaoCompraGovernamentalDomain.getValoresEfetivos (Java 1.8.0): redistribuição só a partir de 2027-03-01.
    if (data < '2027-03-01') return cg;
    const soma = cg.pAliqCBS.add(cg.pAliqIBSUF).add(cg.pAliqIBSMun);
    const comAliquotas = (c, uf, mun) => ({
      pAliqCBS: c, vTribCBS: arredondarValorFiscal(vBC.multiply(percentualParaFracao(c))),
      pAliqIBSUF: uf, vTribIBSUF: arredondarValorFiscal(vBC.multiply(percentualParaFracao(uf))),
      pAliqIBSMun: mun, vTribIBSMun: arredondarValorFiscal(vBC.multiply(percentualParaFracao(mun))),
    });
    // TipoEnteGovernamental.tipoEnteEquivalente: DF (3) equivale a Estado; consórcio (5) e Comitê Gestor (6), a Município.
    const equivalente = ENTE_EQUIVALENTE[tpEnteGov];
    if (equivalente === 1) return comAliquotas(soma, Dec.ZERO, Dec.ZERO);
    const pAliqCBSFinal = arredondarAliquotaPublicada(
      cg.pAliqCBS.subtract(cg.pAliqCBS.multiply(percentualParaFracao(pTransferencia))));
    const pAliqRecebedor = soma.subtract(pAliqCBSFinal);
    if (equivalente === 2) return comAliquotas(pAliqCBSFinal, pAliqRecebedor, Dec.ZERO);
    return comAliquotas(pAliqCBSFinal, Dec.ZERO, pAliqRecebedor);
  }

  #trataImpactoCompraGov(tributo, aliquotaEfetiva, valor, vBC) {
    if (!tributo) return;
    if (!tributo.grupoReducao) tributo.grupoReducao = { pRedAliq: Dec.ZERO, pAliqEfet: null };
    const reg = tributo.tributacaoRegular;
    if (reg) {
      tributo.grupoReducao.pRedAliq = Dec.ZERO;
      tributo.grupoReducao.pAliqEfet = Dec.ZERO;
      tributo.tributoDevido = Dec.ZERO;
      reg.aliquotaEfetiva = aliquotaEfetiva;
      reg.tributoDevido = valor;
      return;
    }
    tributo.grupoReducao.pAliqEfet = aliquotaEfetiva;
    const dif = tributo.grupoDiferimento;
    if (!dif) { tributo.tributoDevido = valor; return; }
    const bruto = arredondarValorFiscal(vBC.multiply(percentualParaFracao(aliquotaEfetiva)));
    const vDif = arredondarValorFiscal(vBC.multiply(percentualParaFracao(aliquotaEfetiva)).multiply(percentualParaFracao(dif.pDif)));
    dif.vDif = vDif;
    const devido = bruto.subtract(vDif);
    tributo.tributoDevido = devido.signum() < 0 ? Dec.ZERO : devido;
  }

  #tributacaoRegular(cbs, ibsUF, ibsMun) {
    let out = null;
    const aplica = (t, prefixo) => {
      const tr = t?.tributacaoRegular;
      if (!tr) return false;
      if (!out) out = { CSTReg: tr.cst, cClassTribReg: tr.cClassTrib };
      out[`pAliqEfetReg${prefixo}`] = num(tr.aliquotaEfetiva);
      out[`vTribReg${prefixo}`] = num(tr.tributoDevido);
      return true;
    };
    const algum = aplica(cbs, 'CBS') || aplica(ibsUF, 'IBSUF') || aplica(ibsMun, 'IBSMun');
    aplica(cbs, 'CBS'); aplica(ibsUF, 'IBSUF'); aplica(ibsMun, 'IBSMun');
    return algum ? out : null;
  }

  // ─────────────────────── Memória de cálculo ───────────────────────

  #fundamentacao(idCltr, data) {
    const v = this.fundamentacoesClassificacao.find(([cltr, , ini, fim]) => cltr === idCltr && vigente(ini, fim, data));
    if (!v) return { textoCurto: null, memoriaCalculo: null };
    const legal = this.fundamentacoesLegais.find(([id]) => id === v[1]);
    const cltr = this.classificacoes.find(([id]) => id === idCltr);
    return { textoCurto: legal ? legal[2] : null, memoriaCalculo: cltr ? cltr[10] : null };
  }

  #tratamentoDescricao(idTrat) {
    const t = this.tratamentos.find(row => row[0] === idTrat);
    return t ? t[1] : null;
  }

  #memoriaCbsIbs(trat, tributo, item, data) {
    if (!this.memoriaCalculoHabilitada) return null;
    const fund = this.#fundamentacao(trat.idClassificacaoTributaria, data);
    const monoAliquota = tributo?.grupoMonofasia?.tributoMonofasico?.aliquotaAdRem ?? null;
    const valores = {
      norma: fund.textoCurto, tratamento: this.#tratamentoDescricao(trat.idTratamentoTributario),
      base_calculo: moeda(tributo?.baseCalculo ?? item.baseCalculo ?? Dec.ZERO),
      aliquota_ad_valorem: percentual(tributo?.aliquota ?? null),
      aliquota_ad_rem: percentual(monoAliquota),
      quantidade: tributo?.quantidade?.toString() ?? item.quantidade?.toString() ?? '0',
      unidade: item.unidade ?? '',
      percentual_reducao: percentual(tributo?.grupoReducao?.pRedAliq ?? null),
      percentual_diferimento: percentual(tributo?.grupoDiferimento?.pDif ?? null),
      valor_diferimento: moeda(tributo?.grupoDiferimento?.vDif ?? null),
      aliquota_desoneracao: percentual(null), montante_desoneracao: moeda(null),
    };
    return substituir(fund.memoriaCalculo, valores);
  }

  #memoriaIs(trat, impostoSeletivo, is, data) {
    const fund = this.#fundamentacao(trat.idClassificacaoTributaria, data);
    const valores = {
      norma: fund.textoCurto, tratamento: this.#tratamentoDescricao(trat.idTratamentoTributario),
      base_calculo: moeda(Dec.of(impostoSeletivo.vBCIS)),
      aliquota_ad_valorem: percentual(nulo(impostoSeletivo.pIS) ? null : Dec.of(impostoSeletivo.pIS)),
      aliquota_ad_rem: percentual(nulo(impostoSeletivo.pISEspec) ? null : Dec.of(impostoSeletivo.pISEspec)),
      quantidade: nulo(is.quantidade) ? '' : is.quantidade.toString(),
      unidade: is.unidade ?? '',
    };
    return substituir(fund.memoriaCalculo, valores);
  }

  #montarOperacao(input, tpEnteGov, data) {
    if (!input.gCompraGov) return null;
    return { gCompraGov: { tpEnteGov, pRedutor: this.#valorRedutor(tpEnteGov, data).toNumber(), tpOperGov: input.gCompraGov.tpOperGov ?? null } };
  }
}

// ─────────────── Funções auxiliares livres ───────────────

const num = d => (d === null || d === undefined ? null : d.toNumber());
const difSaida = dif => (dif ? { vDif: num(dif.vDif), pDif: num(dif.pDif) } : null);
const redSaida = red => (red ? { pRedAliq: num(red.pRedAliq), pAliqEfet: num(red.pAliqEfet) } : null);

function compraGovSaida(idTributo, aliquotaEfetiva, valor) {
  const p = aliquotaEfetiva.movePointRight(2);
  const saida = { pAliqCBS: Dec.ZERO, vTribCBS: Dec.ZERO, pAliqIBSUF: Dec.ZERO, vTribIBSUF: Dec.ZERO, pAliqIBSMun: Dec.ZERO, vTribIBSMun: Dec.ZERO };
  if (idTributo === TRIBUTO.CBS) { saida.pAliqCBS = p; saida.vTribCBS = valor; }
  else if (idTributo === TRIBUTO.IBS_UF) { saida.pAliqIBSUF = p; saida.vTribIBSUF = valor; }
  else if (idTributo === TRIBUTO.IBS_MUN) { saida.pAliqIBSMun = p; saida.vTribIBSMun = valor; }
  else throw interno('Tributo sem compra governamental.');
  return saida;
}

const compraGovSaidaJson = cg => ({
  pAliqIBSUF: num(cg.pAliqIBSUF), vTribIBSUF: num(cg.vTribIBSUF),
  pAliqIBSMun: num(cg.pAliqIBSMun), vTribIBSMun: num(cg.vTribIBSMun),
  pAliqCBS: num(cg.pAliqCBS), vTribCBS: num(cg.vTribCBS),
});

/** Formatação pt-BR: #,##0.00 para moeda e #,##0.00## para percentuais. */
const fmt = (d, casasMin, casasMax) => {
  const v = d === null || d === undefined ? Dec.ZERO : d;
  const arred = v.setScale(casasMax);
  const [i, f = ''] = arred.toString().replace('-', '').split('.');
  const fracao = f.padEnd(casasMin, '0');
  return `${v.signum() < 0 ? '-' : ''}${Number(i).toLocaleString('pt-BR')},${fracao}`;
};
const moeda = d => fmt(d, 2, 2);
const percentual = d => fmt(d, 2, 4);
const defaultString = v => (v === null || v === undefined || v === '' ? '0' : String(v));

/** Substitui placeholders [nome] pelo valor ou '0', sem avaliar código. */
function substituir(template, valores) {
  if (template === null || template === undefined || String(template).trim() === '') {
    return 'Texto de memória de cálculo não encontrado';
  }
  return String(template).replace(/\[([a-z_]+)\]/g, (m, nome) =>
    Object.prototype.hasOwnProperty.call(valores, nome) ? defaultString(valores[nome]) : m);
}

/** Agrega os totais ROC a partir dos detalhes por item. */
function montarTotais(detalhes) {
  const soma = seletor => detalhes.reduce((acc, d) => {
    const v = seletor(d);
    return acc.add(v === null || v === undefined ? Dec.ZERO : Dec.of(v));
  }, Dec.ZERO);
  const possuiIS = detalhes.some(d => d.tribCalc.IS);
  const possuiIbsCbs = detalhes.some(d => d.tribCalc.IBSCBS?.gIBSCBS || d.tribCalc.IBSCBS?.gIBSCBSMono);
  const isTot = possuiIS ? { vIS: num(arredondarValorFiscal(soma(d => d.tribCalc.IS?.vIS))) } : null;
  if (!possuiIbsCbs) return { ISTot: isTot, IBSCBSTot: null };
  const grupo = d => d.tribCalc.IBSCBS?.gIBSCBS ?? {};
  const vBC = arredondarValorFiscal(soma(d => grupo(d).vBC));
  const temUF = detalhes.some(d => grupo(d).gIBSUF);
  const temMun = detalhes.some(d => grupo(d).gIBSMun);
  const temCBS = detalhes.some(d => grupo(d).gCBS);
  const somaDif = sub => soma(d => grupo(d)[sub]?.gDif?.vDif);
  const gIBS = (temUF || temMun) ? {
    gIBSUF: temUF ? { vDif: num(arredondarValorFiscal(somaDif('gIBSUF'))), vDevTrib: 0, vIBSUF: num(arredondarValorFiscal(soma(d => grupo(d).gIBSUF?.vIBSUF))) } : null,
    gIBSMun: temMun ? { vDif: num(arredondarValorFiscal(somaDif('gIBSMun'))), vDevTrib: 0, vIBSMun: num(arredondarValorFiscal(soma(d => grupo(d).gIBSMun?.vIBSMun))) } : null,
    vIBS: num(arredondarValorFiscal(soma(d => grupo(d).vIBS))),
    vCredPres: 0, vCredPresCondSus: 0,
  } : null;
  const gCBS = temCBS ? {
    vDif: num(arredondarValorFiscal(somaDif('gCBS'))),
    vDevTrib: 0,
    vCBS: num(arredondarValorFiscal(soma(d => grupo(d).gCBS?.vCBS))),
    vCredPres: 0, vCredPresCondSus: 0,
  } : { vDif: 0, vDevTrib: 0, vCBS: 0, vCredPres: 0, vCredPresCondSus: 0 };
  const temMono = detalhes.some(d => d.tribCalc.IBSCBS?.gIBSCBSMono);
  const mono = d => d.tribCalc.IBSCBS?.gIBSCBSMono ?? {};
  const gMono = temMono ? {
    vIBSMono: num(arredondarValorFiscal(soma(d => mono(d).gMonoPadrao?.vIBSMono))),
    vCBSMono: num(arredondarValorFiscal(soma(d => mono(d).gMonoPadrao?.vCBSMono))),
    vIBSMonoReten: num(arredondarValorFiscal(soma(d => mono(d).gMonoReten?.vIBSMonoReten))),
    vCBSMonoReten: num(arredondarValorFiscal(soma(d => mono(d).gMonoReten?.vCBSMonoReten))),
    vIBSMonoRet: num(arredondarValorFiscal(soma(d => mono(d).gMonoRet?.vIBSMonoRet))),
    vCBSMonoRet: num(arredondarValorFiscal(soma(d => mono(d).gMonoRet?.vCBSMonoRet))),
  } : { vIBSMono: 0, vCBSMono: 0, vIBSMonoReten: 0, vCBSMonoReten: 0, vIBSMonoRet: 0, vCBSMonoRet: 0 };
  return {
    ISTot: isTot,
    IBSCBSTot: { vBCIBSCBS: num(vBC), gIBS, gCBS, gMono, gEstornoCred: null },
  };
}
