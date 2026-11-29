/**
 * Porta o NfseService Java: base de cálculo simples e consultas de apoio à NFS-e.
 * Reproduz as consultas do IndicadorOperacaoRepository (indicador de operação,
 * local da operação e situações/classificações por NBS) sobre catálogos
 * versionados gerados das migrações Flyway por scripts/gerar-catalogo-flyway.mjs.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { FiscalDecimal } from './fiscal-decimal.js';
import { ValidationError } from './validation-error.js';
import { nbs, indicadores, classifNbs, classificacoes, situacoes } from '../data/nfse-catalogo.js';

const ANO_INICIO_CBS_IBS = 2026;
const ANO_EXTINCAO_PIS_COFINS = 2027;
const ANO_EXTINCAO_ISS = 2033;
const CCLASSTRIB_FALLBACK = '000001';

/** Locais de fornecimento do enum LocalFornecimento (código → descrição). */
export const locaisFornecimento = Object.freeze(new Map([
  [1, 'Endereço diverso do fornecedor, adquirente ou destinatário'],
  [2, 'Local da prestação do serviço diverso do estabelecimento do fornecedor'],
  [3, 'Endereço do destinatário'],
  [4, 'Endereço fornecido para entrega do bem'],
  [5, 'Estabelecimento do fornecedor como local da prestação'],
  [6, 'Local do porto como local da prestação'],
  [7, 'Local da prestação correspondente à extensão da via explorada, proporcionalmente ao território dos entes tributantes'],
  [8, 'Local da retirada do bem'],
  [9, 'Local de início do transporte'],
  [10, 'Local do domicílio principal do destinatário residente ou domiciliado no País, caso o adquirente não seja residente ou domiciliado no País'],
  [11, 'Local do domicílio principal do adquirente residente ou domiciliado no País. Nas aquisições indicadas no art. 11, §4º, II, considera-se domicílio principal do adquirente o estabelecimento matriz'],
  [12, 'local do domicílio principal do destinatário residente ou domiciliado no País'],
  [13, 'Local do evento a que se refere o serviço'],
  [14, 'Localidade do imóvel'],
  [15, 'Estabelecimento do fornecedor como o local da entrega ou disponibilização do bem ao destinatário'],
  [16, 'Local da realização da operação e sua retirada'],
  [17, 'Endereço do destinatário fornecido para entrega ou disponibilização (assim considerado o destino final indicado pelo adquirente)'],
  [18, 'Local onde se encontra o bem móvel material'],
  [19, 'Local onde se encontra o bem móvel material (Local da retirada)'],
  [20, 'Local do domicílio principal do adquirente (estabelecimento matriz)'],
  [21, 'Domicílio principal do destinatário'],
  [22, 'Local de instalação do terminal'],
  [23, 'Local do domicílio principal do adquirente (assim considerada a matriz), nas aquisições realizadas de forma centralizada por contribuinte sujeito ao regime regular do IBS e da CBS que possui mais de um estabelecimento e que não estejam sujeitas a vedação à apropriação de créditos'],
  [24, 'Local da entrega ou disponibilização'],
  [25, 'Local do estabelecimento principal do adquirente (assim considerada a matriz), conforme §4º do art. 11'],
  [26, 'Local do estabelecimento do agente ou de seus representados que figurem na posição devedora da liquidação financeira apurada pela Câmara de Comercialização de Energia Elétrica'],
  [27, 'Local do estabelecimento principal do fornecedor'],
  [28, 'Local do estabelecimento principal do adquirente'],
  [29, 'Localidade do Imóvel (BICE)'],
]));

/** Locais de incidência do enum LocalIncidencia (código → descrição). */
export const locaisIncidencia = Object.freeze(new Map([
  [1, 'Endereço do Destinatário'],
  [2, 'Endereço do Tomador/Adquirente'],
  [3, 'Estabelecimento do Prestador/Fornecedor'],
  [4, 'Local da Prestação'],
  [5, 'Local do Evento'],
  [6, 'Localidade do Imóvel'],
  [7, 'Localização do Trecho'],
]));

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const vigente = (inicio, fim, data) => inicio <= data && (fim === null || fim >= data);

/**
 * Valida uma data ISO AAAA-MM-DD real (dia/mês coerentes com o calendário).
 * @param {string} valor Data textual informada pelo cliente.
 * @param {string} field Identificador seguro do parâmetro no contrato.
 * @returns {string} A mesma data, pronta para comparação lexical de vigência.
 * @throws {ValidationError} Formato inválido ou data inexistente (422).
 */
function dataOcorrencia(valor, field) {
  if (typeof valor !== 'string' || !DATA_ISO.test(valor) || Number.isNaN(Date.parse(`${valor}T00:00:00Z`)) || new Date(`${valor}T00:00:00Z`).toISOString().slice(0, 10) !== valor) {
    throw new ValidationError('Informe a data no formato AAAA-MM-DD.', [{ field }]);
  }
  return valor;
}

/**
 * Formata o cTribNac como o repositório Java: 4 dígitos viram "1.01" e
 * 6 dígitos viram "1.01.01", sem zeros à esquerda do primeiro segmento.
 * @param {string|null} cTribNac Código de tributação nacional (4 ou 6 dígitos).
 * @returns {string|null} Código formatado ou null quando não informado.
 */
function formatarCTribNac(cTribNac) {
  if (cTribNac === undefined || cTribNac === null || cTribNac === '') return null;
  if (!/^\d{4}$|^\d{6}$/.test(cTribNac)) throw new ValidationError('cTribNac deve conter exatamente 4 ou 6 dígitos.', [{ field: 'cTribNac' }]);
  const primeiro = String(Number(cTribNac.slice(0, 2)));
  return cTribNac.length === 4 ? `${primeiro}.${cTribNac.slice(2)}` : `${primeiro}.${cTribNac.slice(2, 4)}.${cTribNac.slice(4)}`;
}

const codigoDescricao = (codigo, mapa, field) => {
  const descricao = mapa.get(codigo);
  if (descricao === undefined) throw new ValidationError(`Código inválido: ${codigo}.`, [{ field }]);
  return { codigo, descricao };
};

/**
 * Serviço de domínio sem estado, composto pela Factory.
 * Replica as consultas do repositório Java sobre dados versionados, sem banco.
 */
export class NfseApoioService {
  /**
   * Constrói o serviço com catálogos substituíveis para testes.
   * @param {object} [catalogo] Tabelas nbs, indicadores, classifNbs, classificacoes e situacoes.
   */
  constructor(catalogo = { nbs, indicadores, classifNbs, classificacoes, situacoes }) {
    this.nbs = catalogo.nbs;
    this.indicadores = catalogo.indicadores;
    this.classifNbs = catalogo.classifNbs;
    this.classificacoes = catalogo.classificacoes;
    this.classificacoesPorId = new Map(catalogo.classificacoes.map(c => [c[0], c]));
    this.situacoesPorId = new Map(catalogo.situacoes.map(s => [s[0], s]));
    this.indicadoresPorId = new Map(catalogo.indicadores.map(i => [i[0], i]));
  }

  /** Descreve os recursos expostos para o OpenAPI. */
  describe() {
    return { operacoes: ['base-calculo', 'indicador-operacao', 'local-operacao', 'locais-fornecimento', 'locais-incidencia', 'situacoes-classificacoes-tributarias'] };
  }

  /**
   * Afere a base de cálculo simples da NFS-e (integra menos não-integra).
   * @param {object} input NfseBaseCalculoInput (anoFatoGerador, valorServico e deduções).
   * @returns {{baseCalculo: number}} Base de cálculo exata como número JSON, como no Java.
   * @throws {ValidationError} Ano anterior a 2026, deduções fora de vigência ou base negativa (422).
   */
  calcularBaseCalculo(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Informe um objeto JSON.');
    const campos = ['anoFatoGerador', 'valorServico', 'descontoIncondicional', 'vCalcReeRepRes', 'vCalcDedRedIBSCBS', 'iss', 'pis', 'cofins'];
    const unknown = Object.keys(input).filter(field => !campos.includes(field));
    if (unknown.length) throw new ValidationError('Existem campos desconhecidos.', unknown.map(field => ({ field })));
    if (!Number.isInteger(input.anoFatoGerador) || input.anoFatoGerador <= 0) throw new ValidationError('Informe anoFatoGerador inteiro positivo.', [{ field: 'anoFatoGerador' }]);
    if (input.anoFatoGerador < ANO_INICIO_CBS_IBS) throw new ValidationError(`O ano do fato gerador deve ser ${ANO_INICIO_CBS_IBS} ou superior.`, [{ field: 'anoFatoGerador' }]);
    const ler = (valor, field) => {
      if (valor === undefined || valor === null) return 0n;
      return FiscalDecimal.parse(valor, field);
    };
    if (input.valorServico === undefined || input.valorServico === null) throw new ValidationError('Informe valorServico.', [{ field: 'valorServico' }]);
    const integra = FiscalDecimal.parse(input.valorServico, 'valorServico');
    if (integra === 0n) throw new ValidationError('valorServico deve ser positivo.', [{ field: 'valorServico' }]);
    const componentes = {
      descontoIncondicional: ler(input.descontoIncondicional, 'descontoIncondicional'),
      vCalcReeRepRes: ler(input.vCalcReeRepRes, 'vCalcReeRepRes'),
      vCalcDedRedIBSCBS: ler(input.vCalcDedRedIBSCBS, 'vCalcDedRedIBSCBS'),
      iss: ler(input.iss, 'iss'),
      pis: ler(input.pis, 'pis'),
      cofins: ler(input.cofins, 'cofins'),
    };
    for (const [limite, grupo] of [[ANO_EXTINCAO_PIS_COFINS, ['PIS', 'COFINS']], [ANO_EXTINCAO_ISS, ['ISS']]]) {
      if (input.anoFatoGerador >= limite) {
        const informados = grupo.filter(nome => componentes[nome.toLowerCase()] !== 0n).sort();
        if (informados.length) throw new ValidationError(`Os seguintes campos não podem ser informados a partir de ${limite}: ${informados.join(', ')}.`, informados.map(nome => ({ field: nome.toLowerCase() })));
      }
    }
    const naoIntegra = Object.values(componentes).reduce((a, b) => a + b, 0n);
    const base = integra - naoIntegra;
    if (base < 0n) throw new ValidationError('Base de cálculo não pode ser negativa. Valores que não integram a base são maiores que o valor do serviço.');
    return { baseCalculo: Number(FiscalDecimal.format(base)) };
  }

  /**
   * Verifica se a combinação NBS + cClassTrib + cIndOp (+ cTribNac) existe e está vigente.
   * @param {object} input NfseValidacaoIndicadorOperacaoInput do Java.
   * @returns {object} Ecoa os campos informados e o booleano `valido`.
   * @throws {ValidationError} Campos obrigatórios ausentes ou mal formatados (422).
   */
  validarIndicadorOperacao(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Informe um objeto JSON.');
    const campos = ['cTribNac', 'cIndOp', 'cClassTrib', 'nbs', 'dataOcorrenciaFatoGerador'];
    const unknown = Object.keys(input).filter(field => !campos.includes(field));
    if (unknown.length) throw new ValidationError('Existem campos desconhecidos.', unknown.map(field => ({ field })));
    for (const [field, padrao] of [['cIndOp', /^\d{6}$/], ['cClassTrib', /^\d{6}$/], ['nbs', /^\d{9}$/]]) {
      if (typeof input[field] !== 'string' || !padrao.test(input[field])) throw new ValidationError(`O campo ${field} deve conter ${padrao === /^\d{9}$/ ? '9' : '6'} dígitos numéricos.`, [{ field }]);
    }
    const data = dataOcorrencia(input.dataOcorrenciaFatoGerador, 'dataOcorrenciaFatoGerador');
    const cTribNac = formatarCTribNac(input.cTribNac);
    const valido = this.classifNbs.some(c => {
      const cltr = this.classificacoesPorId.get(c[3]);
      const ioic = this.indicadoresPorId.get(c[2]);
      return c[1] === input.nbs && cltr?.[1] === input.cClassTrib && ioic?.[1] === input.cIndOp
        && (cTribNac === null || c[0] === cTribNac) && vigente(c[4], c[5], data);
    });
    return { cTribNac: input.cTribNac ?? null, cIndOp: input.cIndOp, cClassTrib: input.cClassTrib, nbs: input.nbs, dataOcorrenciaFatoGerador: data, valido };
  }

  /**
   * Devolve o local de fornecimento e de incidência do indicador vigente na data.
   * @param {string} cIndOp Código do indicador de operação.
   * @param {string} data Data AAAA-MM-DD da ocorrência do fato gerador.
   * @returns {object} NfseLocalOperacaoOutput do Java.
   * @throws {ValidationError} Indicador inexistente/fora de vigência (404) ou parâmetros inválidos (422).
   */
  consultarLocalOperacao(cIndOp, data) {
    if (typeof cIndOp !== 'string' || !/^\d{6}$/.test(cIndOp)) throw new ValidationError('O campo cIndOp deve conter 6 dígitos numéricos.', [{ field: 'cIndOp' }]);
    const dataOc = dataOcorrencia(data, 'dataOcorrenciaFatoGerador');
    const ioic = this.indicadores.find(i => i[1] === cIndOp && vigente(i[5], i[6], dataOc));
    if (!ioic) throw new ValidationError(`Indicador de operação não encontrado: ${cIndOp}.`, [{ field: 'cIndOp' }], 404, 'INDICADOR_OPERACAO_NAO_ENCONTRADO');
    const lf = ioic[3] === null ? null : locaisFornecimento.get(ioic[3]);
    const li = ioic[4] === null ? null : locaisIncidencia.get(ioic[4]);
    return {
      cIndOp, dataOcorrenciaFatoGerador: dataOc,
      codigoLocalFornecimento: ioic[3], localFornecimento: lf ?? null,
      codigoLocalIncidencia: ioic[4], localIncidencia: li ?? null,
    };
  }

  /**
   * Lista os indicadores de operação vigentes na data, opcionalmente ligados a um NBS.
   * Quando o NBS não possui vínculos vigentes, aplica o fallback do Java: a lista geral.
   * @param {string} data Data AAAA-MM-DD da ocorrência.
   * @param {string} [nbsCodigo] Código NBS de 9 dígitos para filtrar por vínculo.
   * @returns {object[]} Lista de NfseIndicadorOperacaoOutput.
   * @throws {ValidationError} NBS inexistente na data (404) ou data inválida (422).
   */
  consultarIndicadoresOperacao(data, nbsCodigo) {
    const dataOc = dataOcorrencia(data, 'dataOcorrenciaFatoGerador');
    if (nbsCodigo !== undefined && nbsCodigo !== null && nbsCodigo !== '') {
      if (typeof nbsCodigo !== 'string' || !/^\d{9}$/.test(nbsCodigo)) throw new ValidationError('O campo nbs deve conter 9 dígitos numéricos.', [{ field: 'nbs' }]);
      if (!this.nbs.some(n => n[0] === nbsCodigo && vigente(n[1], n[2], dataOc))) throw new ValidationError(`NBS não encontrada: ${nbsCodigo}.`, [{ field: 'nbs' }], 404, 'NBS_NAO_ENCONTRADA');
      const ligados = this.classifNbs.filter(c => c[1] === nbsCodigo && vigente(c[4], c[5], dataOc));
      const distintos = new Map();
      for (const c of ligados) {
        const ioic = this.indicadoresPorId.get(c[2]);
        if (ioic && ioic[2] !== null && vigente(ioic[5], ioic[6], dataOc)) distintos.set(ioic[1], { ioic, c });
      }
      if (distintos.size) {
        return [...distintos.values()].sort((a, b) => a.ioic[1].localeCompare(b.ioic[1])).map(({ ioic, c }) => this.#indicador(ioic, c[6], c[7]));
      }
    }
    return this.indicadores
      .filter(i => i[2] !== null && vigente(i[5], i[6], dataOc))
      .map(i => this.#indicador(i, null, null));
  }

  #indicador(ioic, onerosa, exterior) {
    const lf = ioic[3] === null ? null : locaisFornecimento.get(ioic[3]);
    const li = ioic[4] === null ? null : locaisIncidencia.get(ioic[4]);
    return {
      cIndOp: ioic[1], tipoOperacao: ioic[2],
      codigoLocalFornecimento: ioic[3], localFornecimento: lf ?? null,
      codigoLocalIncidencia: ioic[4], localIncidencia: li ?? null,
      prestacaoServicoOnerosa: onerosa === null ? null : onerosa === 1,
      adquirenteExterior: exterior === null ? null : exterior === 1,
    };
  }

  /**
   * Lista os locais de fornecimento, ou um único quando `codigo` é informado.
   * @param {number|string} [codigo] Código do enum LocalFornecimento.
   * @returns {object[]} Pares código/descrição.
   */
  consultarLocaisFornecimento(codigo) {
    if (codigo === undefined || codigo === null || codigo === '') {
      return [...locaisFornecimento].map(([c, descricao]) => ({ codigo: c, descricao }));
    }
    const numero = Number(codigo);
    if (!Number.isInteger(numero)) throw new ValidationError('Informe o código como inteiro.', [{ field: 'codigo' }]);
    return [codigoDescricao(numero, locaisFornecimento, 'codigo')];
  }

  /**
   * Lista os locais de incidência, ou um único quando `codigo` é informado.
   * @param {number|string} [codigo] Código do enum LocalIncidencia.
   * @returns {object[]} Pares código/descrição.
   */
  consultarLocaisIncidencia(codigo) {
    if (codigo === undefined || codigo === null || codigo === '') {
      return [...locaisIncidencia].map(([c, descricao]) => ({ codigo: c, descricao }));
    }
    const numero = Number(codigo);
    if (!Number.isInteger(numero)) throw new ValidationError('Informe o código como inteiro.', [{ field: 'codigo' }]);
    return [codigoDescricao(numero, locaisIncidencia, 'codigo')];
  }

  /**
   * Lista situações e classificações tributárias vinculadas a um NBS na data.
   * Aplica o fallback do Java para a classificação 000001 quando não há vínculo.
   * @param {string} nbsCodigo Código NBS de 9 dígitos.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} Lista de NfseSituacaoClassificacaoOutput.
   * @throws {ValidationError} NBS inexistente/fora de vigência (404) ou parâmetros inválidos (422).
   */
  consultarSituacoesClassificacoesPorNbs(nbsCodigo, data) {
    if (typeof nbsCodigo !== 'string' || !/^\d{9}$/.test(nbsCodigo)) throw new ValidationError('O campo nbs deve conter 9 dígitos numéricos.', [{ field: 'nbs' }]);
    const dataOc = dataOcorrencia(data, 'dataOcorrenciaFatoGerador');
    if (!this.nbs.some(n => n[0] === nbsCodigo && vigente(n[1], n[2], dataOc))) throw new ValidationError(`NBS não encontrada: ${nbsCodigo}.`, [{ field: 'nbs' }], 404, 'NBS_NAO_ENCONTRADA');
    const par = cltr => {
      const situacao = this.situacoesPorId.get(cltr[3]);
      return situacao && vigente(situacao[3], situacao[4], dataOc)
        ? { codigoSituacaoTributaria: situacao[1], descricaoSituacaoTributaria: situacao[2], codigoClassificacaoTributaria: cltr[1], descricaoClassificacaoTributaria: cltr[2] }
        : null;
    };
    const vistos = new Map();
    for (const c of this.classifNbs) {
      if (c[1] !== nbsCodigo || !vigente(c[4], c[5], dataOc)) continue;
      const cltr = this.classificacoesPorId.get(c[3]);
      if (cltr && vigente(cltr[4], cltr[5], dataOc)) vistos.set(cltr[1], par(cltr));
    }
    const resultado = [...vistos.values()].filter(Boolean)
      .sort((a, b) => a.codigoClassificacaoTributaria.localeCompare(b.codigoClassificacaoTributaria) || a.codigoSituacaoTributaria.localeCompare(b.codigoSituacaoTributaria));
    if (resultado.length) return resultado;
    const fallback = this.classificacoes.filter(c => c[1] === CCLASSTRIB_FALLBACK && vigente(c[4], c[5], dataOc)).map(par).filter(Boolean);
    return fallback.slice(0, 1);
  }
}
