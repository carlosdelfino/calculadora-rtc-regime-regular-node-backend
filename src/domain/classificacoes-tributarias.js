/**
 * Porta as consultas de situações (CST) e classificações tributárias (cClassTrib)
 * do DadosAbertosService Java.
 * Reproduz as queries nativas de TratamentoClassificacaoRepository,
 * TipoDfeClassificacaoRepository e SituacaoTributariaRepository sobre o catálogo
 * Flyway versionado, preservando quais vigências cada consulta avalia.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { dataReferencia, vigente } from './data-referencia.js';
import * as catalogoPadrao from '../data/classificacoes-catalogo.js';

/** IDs da tabela TRIBUTO; IS=1 separa as consultas de Imposto Seletivo das de CBS/IBS. */
const TRIBUTO = Object.freeze({ IS: 1, CBS: 2, IBSUF: 3, IBSMUN: 4 });
const SIGLAS_TRIBUTO = Object.freeze({ cbsIbs: ['CBS', 'IBSUF', 'IBSMun'], is: ['IS'] });
/** Nomes do SiglasDFeEnum Java; a sigla normalizada deve coincidir com um deles. */
const SIGLAS_DFE = Object.freeze(['NFEABI', 'NFE', 'NFCE', 'CTE', 'CTEOS', 'CTESIMPLIFICADO', 'BPE', 'BPETA', 'BPETM', 'NF3E', 'NFSE', 'NFSEVIA', 'NFCOM', 'DERE', 'DIR', 'DUIMP', 'NFAG', 'NFGAS']);
/** SiglasDFeEnum.IMPOSTO_SELETIVO_APLICAVEL: únicos DF-e com classificações de IS. */
const DFE_IMPOSTO_SELETIVO = new Set(['NFE', 'NFCE']);
/** Mesma data de corte de getWarningDadosSimuladosPorData (CASO_GERAL = 1). */
const DATA_LIMITE_DADOS_SIMULADOS = '2027-01-01';

/** SiglasDFeEnum.normalizarSigla: maiúsculas sem espaços, hífens ou sublinhados. */
export const normalizarSiglaDfe = sigla => (sigla === undefined || sigla === null ? '' : String(sigla).toUpperCase().replace(/[\s\-_]/g, ''));
/** Normalização SQL UPPER(REPLACE(' ', '-', '_')) aplicada a TPDF_SIGLA. */
const normalizarSiglaSql = sigla => sigla.toUpperCase().replace(/[ \-_]/g, '');
/** Conversão Java `m[i] != null && ((Integer) m[i]) != 0`. */
const indicador = valor => valor !== null && valor !== undefined && valor !== 0;
const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** @JsonInclude(NON_NULL): remove nulos preservando a ordem de declaração do DTO. */
const semNulos = objeto => Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== null && valor !== undefined));

/**
 * Replica parseToLocalDate do Java: texto ISO válido vira data; qualquer outro valor vira null.
 * @param {*} valor Coluna lida do catálogo.
 * @returns {string|null} Data AAAA-MM-DD ou null.
 */
function dataOuNulo(valor) {
  if (valor === null || valor === undefined) return null;
  try { return dataReferencia(String(valor)); } catch { return null; }
}

/**
 * Serviço de domínio sem estado de requisição, composto pela Factory.
 * Indexa o catálogo uma vez na construção; instâncias são imutáveis e seguras
 * para reuso entre requisições concorrentes.
 */
export class ClassificacoesTributariasService {
  /**
   * Constrói o serviço com catálogo substituível para testes.
   * @param {object} [catalogo] Tabelas geradas por scripts/gerar-catalogo-flyway.mjs.
   */
  constructor(catalogo = catalogoPadrao) {
    const indexar = (linhas, mapear) => new Map(linhas.map(linha => { const item = mapear(linha); return [item.id, item]; }));
    const agrupar = (itens, chave) => itens.reduce((mapa, item) => mapa.set(item[chave], [...(mapa.get(item[chave]) ?? []), item]), new Map());
    this.situacoes = indexar(catalogo.situacoes, ([id, codigo, descricao, inicio, fim, gIbsCbs, gRed, gDif]) => ({ id, codigo, descricao, inicio, fim, gIbsCbs, gRed, gDif }));
    this.classificacoes = [...indexar(catalogo.classificacoes, ([id, codigo, descricao, situacao, tipoAliquota, nomenclatura, apropriacaoCbs, apropriacaoIbs, presumidoFornecedor, presumidoAdquirente, creditoOperacaoAntecedente, inicio, fim, gCredPresOper, dataAtualizacao, tpRbsn]) => ({ id, codigo, descricao, situacao, tipoAliquota, nomenclatura, apropriacaoCbs, apropriacaoIbs, presumidoFornecedor, presumidoAdquirente, creditoOperacaoAntecedente, inicio, fim, gCredPresOper, dataAtualizacao, tpRbsn })).values()];
    this.classificacoesPorId = new Map(this.classificacoes.map(c => [c.id, c]));
    this.tratamentos = indexar(catalogo.tratamentos, ([id, descricao, incompativelSuspensao, exigeDesoneracao, possuiPercentualReducao, inicio, fim]) => ({ id, descricao, incompativelSuspensao, exigeDesoneracao, possuiPercentualReducao, inicio, fim }));
    this.vinculosTratamento = catalogo.tratamentosClassificacao.map(([classificacao, tratamento, inicio, fim]) => ({ classificacao, tratamento, inicio, fim }));
    this.tributosPorSituacao = agrupar(catalogo.tributosSituacao.map(([situacao, tributo, inicio, fim]) => ({ situacao, tributo, inicio, fim })), 'situacao');
    this.tributosSituacao = catalogo.tributosSituacao.map(([situacao, tributo, inicio, fim]) => ({ situacao, tributo, inicio, fim }));
    this.tributos = indexar(catalogo.tributos, ([id, sigla, inicio, fim]) => ({ id, sigla, inicio, fim }));
    this.percentuais = agrupar(catalogo.percentuaisReducao.map(([classificacao, tributo, valor, inicio, fim]) => ({ classificacao, tributo, valor, inicio, fim })), 'classificacao');
    this.tiposDfe = indexar(catalogo.tiposDfe, ([id, sigla, descricao, tipo]) => ({ id, sigla, descricao, tipo }));
    this.vinculosDfe = catalogo.tiposDfeClassificacao.map(([classificacao, tipoDfe, inicio, fim]) => ({ classificacao, tipoDfe, inicio, fim }));
    this.vinculosDfePorClassificacao = agrupar(this.vinculosDfe, 'classificacao');
    this.atoresClassificacao = (catalogo.atorClassificacao ?? []).map(([classificacao, ator, papel, inicio, fim]) => ({ classificacao, ator, papel, inicio, fim }));
  }

  /** Descreve os recursos expostos para o OpenAPI. */
  describe() {
    return { siglasDfe: SIGLAS_DFE, dfeImpostoSeletivo: [...DFE_IMPOSTO_SELETIVO] };
  }

  /**
   * Indica o aviso de dados simulados do Java para a data (somente IS a partir de 2027).
   * @param {string} data Data AAAA-MM-DD.
   * @returns {number|undefined} 1 (CASO_GERAL) ou undefined.
   */
  warningDadosSimulados(data) {
    return dataReferencia(data) >= DATA_LIMITE_DADOS_SIMULADOS ? 1 : undefined;
  }

  /**
   * CSTs CBS/IBS com suas classificações, opcionalmente restritas a um tipo de DF-e.
   * Sem sigla, o Java não filtra a vigência da classificação, apenas a do vínculo tributo/CST.
   * @param {string} [siglaDfe] Sigla em qualquer formato (ex.: "nf-e "); vazia equivale a ausente.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} SituacaoClassificacaoAninhadoOutput do Java.
   * @throws {ValidationError} Data inválida (422) ou sigla desconhecida (422 SIGLA_DFE_NAO_ENCONTRADA).
   */
  consultarCstsComClassificacoesCbsIbs(siglaDfe, data) {
    const dataRef = dataReferencia(data);
    if (siglaDfe === undefined || siglaDfe === null || siglaDfe.trim() === '') {
      return this.#agruparCsts(this.classificacoes.flatMap(c => this.#linhasCst(c, dataRef, tributo => tributo !== TRIBUTO.IS)));
    }
    const chave = this.#siglaDfe(siglaDfe);
    return this.#agruparCsts(this.vinculosDfe
      .filter(v => vigente(v.inicio, v.fim, dataRef) && this.tiposDfe.has(v.tipoDfe) && normalizarSiglaSql(this.tiposDfe.get(v.tipoDfe).sigla) === chave)
      .flatMap(v => this.#linhasCst(this.classificacoesPorId.get(v.classificacao), dataRef, tributo => tributo !== TRIBUTO.IS)));
  }

  /**
   * CSTs do Imposto Seletivo com suas classificações. DF-e fora de NF-e/NFC-e retorna vazio,
   * como o Java, que ainda não vincula classificações de IS aos tipos de DF-e.
   * @param {string} [siglaDfe] Sigla opcional em qualquer formato.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} SituacaoClassificacaoAninhadoOutput do Java.
   * @throws {ValidationError} Data inválida ou sigla desconhecida (422).
   */
  consultarCstsComClassificacoesIs(siglaDfe, data) {
    const dataRef = dataReferencia(data);
    if (siglaDfe !== undefined && siglaDfe !== null && siglaDfe.trim() !== '' && !DFE_IMPOSTO_SELETIVO.has(this.#siglaDfe(siglaDfe))) return [];
    return this.#agruparCsts(this.classificacoes.flatMap(c => this.#linhasCst(c, dataRef, tributo => tributo === TRIBUTO.IS)));
  }

  /**
   * Situações tributárias do Imposto Seletivo cujo vínculo com o tributo está vigente.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} SituacaoTributariaDadosAbertosOutput do Java ({id, codigo, descricao}).
   */
  consultarSituacoesTributariasImpostoSeletivo(data) {
    const dataRef = dataReferencia(data);
    return this.tributosSituacao
      .filter(t => t.tributo === TRIBUTO.IS && vigente(t.inicio, t.fim, dataRef) && this.situacoes.has(t.situacao))
      .map(t => { const { id, codigo, descricao } = this.situacoes.get(t.situacao); return semNulos({ id, codigo, descricao }); });
  }

  /**
   * Classificações CBS/IBS vigentes (consultarTratamentoClassificacaoCbsIbs sem código).
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} ClassificacaoTributariaDadosAbertosOutput ordenadas por código.
   */
  consultarClassificacoesCbsIbs(data) {
    const dataRef = dataReferencia(data);
    return this.#linhasCbsIbs(dataRef).map(linha => this.#saidaCbsIbs(linha, dataRef));
  }

  /**
   * Classificação CBS/IBS por código, incluindo tipoReceitaBrutaSimplesNacional.
   * @param {string} cClassTrib Código da classificação.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object} ClassificacaoTributariaDadosAbertosOutput da primeira linha.
   * @throws {ValidationError} Inexistente na data (404 CLASSIFICACAO_NAO_ENCONTRADA).
   */
  consultarClassificacaoCbsIbsPorCodigo(cClassTrib, data) {
    const dataRef = dataReferencia(data);
    const [linha] = this.#linhasCbsIbs(dataRef, cClassTrib);
    if (!linha) throw this.#naoEncontrada(cClassTrib, 'CBS e IBS', dataRef);
    return this.#saidaCbsIbs(linha, dataRef, { tipoReceitaBrutaSimplesNacional: linha.classificacao.tpRbsn });
  }

  /**
   * Classificações do Imposto Seletivo vigentes.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} ClassificacaoTributariaDadosAbertosOutput ordenadas por código.
   */
  consultarClassificacoesImpostoSeletivo(data) {
    const dataRef = dataReferencia(data);
    return this.#linhasIs(dataRef).map(linha => this.#saidaIs(linha, dataRef));
  }

  /**
   * Classificação do Imposto Seletivo por código.
   * @param {string} cClassTrib Código da classificação.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object} ClassificacaoTributariaDadosAbertosOutput.
   * @throws {ValidationError} Inexistente na data (404 CLASSIFICACAO_NAO_ENCONTRADA).
   */
  consultarClassificacaoIsPorCodigo(cClassTrib, data) {
    const dataRef = dataReferencia(data);
    const [linha] = this.#linhasIs(dataRef, cClassTrib);
    if (!linha) throw this.#naoEncontrada(cClassTrib, 'IS', dataRef);
    return this.#saidaIs(linha, dataRef);
  }

  /**
   * Classificações de um CST para um conjunto de tributos (CBS/IBS ou IS).
   * @param {string} cst Código da situação tributária (ex.: 000).
   * @param {'cbsIbs'|'is'} conjunto Conjunto de tributos do endpoint.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} ClassificacaoTributariaDadosAbertosOutput; CST desconhecido retorna vazio.
   */
  consultarClassificacoesPorCst(cst, conjunto, data) {
    const dataRef = dataReferencia(data);
    const siglas = SIGLAS_TRIBUTO[conjunto];
    const aplicavel = situacao => (this.tributosPorSituacao.get(situacao.id) ?? []).some(t => {
      const tributo = this.tributos.get(t.tributo);
      return tributo && siglas.includes(tributo.sigla) && vigente(t.inicio, t.fim, dataRef) && vigente(tributo.inicio, tributo.fim, dataRef);
    });
    return this.#juncaoTratamento(dataRef, true)
      .filter(({ situacao }) => situacao.codigo === cst && aplicavel(situacao))
      .map(linha => this.#saidaBasica(linha, dataRef, { dataAtualizacao: dataOuNulo(linha.classificacao.dataAtualizacao) }));
  }

  /**
   * Endpoint legado (deprecated no Java desde 2026-01-13): classificações por ID de situação.
   * @param {string} idSituacaoTributaria ID numérico da situação tributária.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} ClassificacaoTributariaDadosAbertosOutput ordenadas por código.
   * @throws {ValidationError} ID não numérico (422).
   */
  consultarClassificacoesPorIdSituacao(idSituacaoTributaria, data) {
    if (typeof idSituacaoTributaria !== 'string' || !/^\d{1,18}$/.test(idSituacaoTributaria)) {
      throw new ValidationError('O identificador da situação tributária deve ser numérico.', [{ field: 'idSituacaoTributaria' }]);
    }
    const dataRef = dataReferencia(data);
    const id = Number(idSituacaoTributaria);
    return this.#juncaoTratamento(dataRef, true)
      .filter(({ classificacao }) => classificacao.situacao === id)
      .map(linha => this.#saidaBasica(linha, dataRef, { dataAtualizacao: dataOuNulo(linha.classificacao.dataAtualizacao) }));
  }

  /**
   * Validade de uma classificação CBS/IBS para um tipo de DF-e e grupos exigidos no documento.
   * @param {string} siglaDfe Sigla do DF-e em qualquer formato (ex.: NFSe, nf-e).
   * @param {string} cClassTrib Código da classificação.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object} ValidadeDfeClassificacaoTributariaDadosAbertosOutput do Java.
   * @throws {ValidationError} Classificação inexistente (404) antes de sigla desconhecida (422), como no Java.
   */
  consultarValidadeDfe(siglaDfe, cClassTrib, data) {
    const dataRef = dataReferencia(data);
    const linha = this.#juncaoTratamento(dataRef, true)
      .find(({ classificacao, situacao }) => classificacao.codigo === cClassTrib && this.#tributosVigentes(situacao, dataRef, t => t === TRIBUTO.CBS).length > 0);
    if (!linha) throw this.#naoEncontrada(cClassTrib, siglaDfe, dataRef);
    const chave = this.#siglaDfe(siglaDfe);
    const { classificacao, situacao, tratamento } = linha;
    return semNulos({
      siglaDfeInformado: siglaDfe,
      validoParaSiglaDfeInformado: this.#tiposDfe(classificacao.id, dataRef).some(t => normalizarSiglaDfe(t.sigla) === chave),
      nomenclatura: classificacao.nomenclatura,
      exigeGrupoTributacaoRegular: indicador(tratamento.exigeDesoneracao),
      permiteDiferimento: indicador(situacao.gDif),
      possibilidadeCreditoPresumido: classificacao.gCredPresOper === 1,
      exigeGrupoIbsCbs: situacao.gIbsCbs === 1,
    });
  }

  /**
   * ClassificacaoTributariaRepository.listarCodigosClassificacoesPorAtores:
   * classificação vigente sem vínculo vigente no papel admite qualquer ator;
   * com vínculos, exige o ator informado. Filtros informados compõem E lógico;
   * siglaDfe apenas filtra (sigla desconhecida resulta em lista vazia).
   * @param {string} data Data AAAA-MM-DD.
   * @param {object} [filtros] {fornecedor, adquirente} ids numéricos e siglaDfe em qualquer formato.
   * @returns {object[]} Mesma saída de consultarClassificacoesCbsIbs, filtrada pelos códigos admitidos.
   * @throws {ValidationError} fornecedor/adquirente não numéricos (400), data inválida (422).
   */
  consultarClassificacoesCbsIbsPorAtores(data, { fornecedor, adquirente, siglaDfe } = {}) {
    const dataRef = dataReferencia(data);
    const idFornecedor = this.#idAtor(fornecedor, 'fornecedor');
    const idAdquirente = this.#idAtor(adquirente, 'adquirente');
    if (idFornecedor === null && idAdquirente === null && (siglaDfe === undefined || siglaDfe === null || siglaDfe.trim() === '')) {
      return this.consultarClassificacoesCbsIbs(dataRef);
    }
    const chaveDfe = siglaDfe === undefined || siglaDfe === null || siglaDfe.trim() === '' ? null : normalizarSiglaDfe(siglaDfe);
    const atoresVigentes = papel => id => this.atoresClassificacao
      .filter(a => a.classificacao === id && a.papel === papel && vigente(a.inicio, a.fim, dataRef));
    const admitido = classificacao => {
      if (idFornecedor !== null) {
        const vinculos = atoresVigentes('Fornecedor')(classificacao.id);
        if (vinculos.length > 0 && !vinculos.some(a => a.ator === idFornecedor)) return false;
      }
      if (idAdquirente !== null) {
        const vinculos = atoresVigentes('Adquirente')(classificacao.id);
        if (vinculos.length > 0 && !vinculos.some(a => a.ator === idAdquirente)) return false;
      }
      if (chaveDfe !== null) {
        const temDfe = (this.vinculosDfePorClassificacao.get(classificacao.id) ?? [])
          .filter(v => vigente(v.inicio, v.fim, dataRef) && this.tiposDfe.has(v.tipoDfe))
          .some(v => normalizarSiglaSql(this.tiposDfe.get(v.tipoDfe).sigla) === chaveDfe);
        if (!temDfe) return false;
      }
      return true;
    };
    const codigos = new Set(this.classificacoes
      .filter(c => vigente(c.inicio, c.fim, dataRef) && admitido(c))
      .map(c => c.codigo));
    return this.consultarClassificacoesCbsIbs(dataRef).filter(c => codigos.has(c.codigo));
  }

  #idAtor(valor, campo) {
    if (valor === undefined || valor === null || valor === '') return null;
    if (!/^\d{1,18}$/.test(String(valor))) {
      throw new ValidationError(`O parâmetro ${campo} deve ser numérico.`, [{ field: campo }], 400, 'CAMPO_INVALIDO');
    }
    return Number(valor);
  }

  #siglaDfe(sigla) {
    const chave = normalizarSiglaDfe(sigla);
    if (!SIGLAS_DFE.includes(chave)) throw new ValidationError(`Sigla DFe inválida: ${sigla}`, [{ field: 'siglaDfe' }], 422, 'SIGLA_DFE_NAO_ENCONTRADA');
    return chave;
  }

  #naoEncontrada(codigo, tributo, data) {
    return new ValidationError(`Classificação tributária não encontrada para código ${codigo} e data ${data} (${tributo})`, [{ field: 'cClassTrib' }], 404, 'CLASSIFICACAO_NAO_ENCONTRADA');
  }

  #tributosVigentes(situacao, data, aceitar) {
    return (this.tributosPorSituacao.get(situacao.id) ?? []).filter(t => aceitar(t.tributo) && vigente(t.inicio, t.fim, data));
  }

  /** Linhas [idCst, cst, descCst, cClassTrib, descClass] da junção CT × ST × TRIBUTO_SITUACAO vigente. */
  #linhasCst(classificacao, data, aceitar) {
    const situacao = classificacao && this.situacoes.get(classificacao.situacao);
    if (!situacao) return [];
    return this.#tributosVigentes(situacao, data, aceitar).map(() => [situacao.id, situacao.codigo, situacao.descricao, classificacao.codigo, classificacao.descricao]);
  }

  /** SELECT DISTINCT ... ORDER BY SITR_CD, CLTR_CD seguido do agrupamento LinkedHashMap por CST. */
  #agruparCsts(linhas) {
    const distintas = [...new Map(linhas.map(linha => [JSON.stringify(linha), linha])).values()]
      .sort((a, b) => comparar(a[1], b[1]) || comparar(a[3], b[3]));
    const porCst = new Map();
    for (const [id, codigo, descricao, codigoClassificacao, descricaoClassificacao] of distintas) {
      if (!porCst.has(codigo)) porCst.set(codigo, semNulos({ id, codigo, descricao, classificacoesTributarias: [] }));
      porCst.get(codigo).classificacoesTributarias.push(semNulos({ codigo: codigoClassificacao, descricao: descricaoClassificacao }));
    }
    return [...porCst.values()];
  }

  /**
   * Junção TRATAMENTO_CLASSIFICACAO × CLASSIFICACAO × SITUACAO × TRATAMENTO_TRIBUTARIO
   * vigente na data, ordenada por código de classificação (ordenação estável).
   * @param {string} data Data validada.
   * @param {boolean} situacaoVigente Se a vigência da situação entra no WHERE da query original.
   */
  #juncaoTratamento(data, situacaoVigente) {
    return this.vinculosTratamento.flatMap(vinculo => {
      const classificacao = this.classificacoesPorId.get(vinculo.classificacao);
      const situacao = classificacao && this.situacoes.get(classificacao.situacao);
      const tratamento = this.tratamentos.get(vinculo.tratamento);
      const ok = situacao && tratamento && vigente(vinculo.inicio, vinculo.fim, data) && vigente(classificacao.inicio, classificacao.fim, data)
        && vigente(tratamento.inicio, tratamento.fim, data) && (!situacaoVigente || vigente(situacao.inicio, situacao.fim, data));
      return ok ? [{ classificacao, situacao, tratamento }] : [];
    }).sort((a, b) => comparar(a.classificacao.codigo, b.classificacao.codigo));
  }

  /** consultarTratamentoClassificacaoCbsIbs: sem vigência da situação, com CBS vigente e LEFT JOIN dos percentuais. */
  #linhasCbsIbs(data, codigo) {
    const percentuais = (classificacao, tributo) => {
      const vigentes = (this.percentuais.get(classificacao.id) ?? []).filter(p => p.tributo === tributo && vigente(p.inicio, p.fim, data)).map(p => p.valor);
      return vigentes.length ? vigentes : [null];
    };
    return this.#juncaoTratamento(data, false)
      .filter(({ classificacao }) => codigo === undefined || classificacao.codigo === codigo)
      .flatMap(linha => this.#tributosVigentes(linha.situacao, data, t => t === TRIBUTO.CBS).flatMap(() =>
        percentuais(linha.classificacao, TRIBUTO.CBS).flatMap(cbs => percentuais(linha.classificacao, TRIBUTO.IBSUF).flatMap(ibsUf =>
          percentuais(linha.classificacao, TRIBUTO.IBSMUN).map(ibsMun => ({ ...linha, cbs, ibsUf, ibsMun }))))));
  }

  /** consultarTratamentoClassificacaoImpostoSeletivo: situação vigente e vínculo com IS vigente. */
  #linhasIs(data, codigo) {
    return this.#juncaoTratamento(data, true)
      .filter(({ classificacao }) => codigo === undefined || classificacao.codigo === codigo)
      .flatMap(linha => this.#tributosVigentes(linha.situacao, data, t => t === TRIBUTO.IS).map(() => linha));
  }

  #tiposDfe(idClassificacao, data) {
    return (this.vinculosDfePorClassificacao.get(idClassificacao) ?? [])
      .filter(v => vigente(v.inicio, v.fim, data) && this.tiposDfe.has(v.tipoDfe))
      .map(v => { const { tipo, sigla, descricao } = this.tiposDfe.get(v.tipoDfe); return semNulos({ tipo, sigla, descricao }); });
  }

  /**
   * Monta o DTO na ordem de declaração Java; booleanos primitivos são sempre publicados.
   * @param {object} linha Junção {classificacao, situacao, tratamento}.
   * @param {string} data Data de vigência dos tipos de DF-e.
   * @param {object} campos Campos específicos da consulta, sobrepostos sem alterar a ordem.
   */
  #saidaBasica({ classificacao, situacao, tratamento }, data, campos) {
    return semNulos({
      codigo: classificacao.codigo, descricao: classificacao.descricao, tipoAliquota: classificacao.tipoAliquota, nomenclatura: classificacao.nomenclatura,
      descricaoTratamentoTributario: tratamento.descricao,
      incompativelComSuspensao: indicador(tratamento.incompativelSuspensao), exigeGrupoDesoneracao: indicador(tratamento.exigeDesoneracao),
      possuiPercentualReducao: indicador(situacao.gRed),
      indicaApropriacaoCreditoAdquirenteCbs: false, indicaApropriacaoCreditoAdquirenteIbs: false,
      indicaCreditoPresumidoFornecedor: false, indicaCreditoPresumidoAdquirente: false,
      creditoOperacaoAntecedente: null, percentualReducaoCbs: null, percentualReducaoIbsUf: null, percentualReducaoIbsMun: null,
      tipoReceitaBrutaSimplesNacional: null,
      tiposDfeClassificacao: this.#tiposDfe(classificacao.id, data),
      dataAtualizacao: null,
      ...campos,
    });
  }

  #saidaCbsIbs(linha, data, extra = {}) {
    const { classificacao } = linha;
    return this.#saidaBasica(linha, data, {
      indicaApropriacaoCreditoAdquirenteCbs: indicador(classificacao.apropriacaoCbs), indicaApropriacaoCreditoAdquirenteIbs: indicador(classificacao.apropriacaoIbs),
      indicaCreditoPresumidoFornecedor: indicador(classificacao.presumidoFornecedor), indicaCreditoPresumidoAdquirente: indicador(classificacao.presumidoAdquirente),
      creditoOperacaoAntecedente: classificacao.creditoOperacaoAntecedente,
      percentualReducaoCbs: linha.cbs, percentualReducaoIbsUf: linha.ibsUf, percentualReducaoIbsMun: linha.ibsMun,
      dataAtualizacao: dataOuNulo(classificacao.dataAtualizacao),
      ...extra,
    });
  }

  /**
   * O Java lê dataAtualizacao do índice 10 da query de IS, que é SITR_IND_GDIF (inteiro);
   * parseToLocalDate falha e o campo é omitido. A paridade preserva esse comportamento.
   */
  #saidaIs(linha, data) {
    return this.#saidaBasica(linha, data, { dataAtualizacao: dataOuNulo(linha.situacao.gDif) });
  }
}
