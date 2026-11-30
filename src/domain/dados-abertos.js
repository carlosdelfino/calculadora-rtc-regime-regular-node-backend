/**
 * Porta o subconjunto de localidades e nomenclaturas do DadosAbertosService Java.
 * Replica as consultas de UF/município, NCM, NBS e NBS aplicáveis por
 * classificação sobre catálogos versionados gerados das migrações Flyway por
 * scripts/gerar-catalogo-flyway.mjs, sem banco de dados em runtime.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import {
  ufs, municipios, nbsDescricoes, ncms, nbsAplicaveis, excecoesNbsAplicavel,
  classificacoesCbsIbs, aliquotasAdValorem, aliquotasAdValoremProduto,
  excecoesAdValoremProduto, aliquotasAdRem, aliquotasAdRemProduto,
  excecoesAdRemProduto, aliquotasAdValoremServico, excecoesAdValoremServico,
} from '../data/dados-abertos-catalogo.js';

const TRIBUTO_IMPOSTO_SELETIVO = 1;
const DATA_LIMITE_DADOS_SIMULADOS = '2027-01-01';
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

/** Replica o LTRIM(RTRIM(descricao, ' '), ' -') do repositório Java. */
const descricaoNivel = descricao => descricao.replace(/ +$/, '').replace(/^[- ]+/, '');

/**
 * Serviço de domínio sem estado, composto pela Factory.
 * Replica as consultas de dados abertos do Java sobre dados versionados.
 */
export class DadosAbertosService {
  /**
   * Constrói o serviço com catálogos substituíveis para testes.
   * @param {object} [catalogo] Tabelas geradas pelo script de extração Flyway.
   */
  constructor(catalogo = {
    ufs, municipios, nbsDescricoes, ncms, nbsAplicaveis, excecoesNbsAplicavel,
    classificacoesCbsIbs, aliquotasAdValorem, aliquotasAdValoremProduto,
    excecoesAdValoremProduto, aliquotasAdRem, aliquotasAdRemProduto,
    excecoesAdRemProduto, aliquotasAdValoremServico, excecoesAdValoremServico,
  }) {
    this.c = catalogo;
    this.aliquotasAdValoremPorId = new Map(catalogo.aliquotasAdValorem.map(([id, valor, tbto, inicio, fim]) => [id, { valor, unidade: null, tbto, inicio, fim }]));
    this.aliquotasAdRemPorId = new Map(catalogo.aliquotasAdRem.map(([id, valor, unidade, tbto, inicio, fim]) => [id, { valor, unidade, tbto, inicio, fim }]));
    this.ncmsPorCodigo = new Map(catalogo.ncms.map(n => [n[0], n]));
    this.nbsPorCodigo = new Map(catalogo.nbsDescricoes.map(n => [n[0], n]));
  }

  /** Descreve os recursos expostos para o OpenAPI. */
  describe() {
    return { operacoes: ['ufs', 'ufs/municipios', 'ncm', 'ncm/vigentes', 'nbs', 'nbs/lista', 'nbs-aplicaveis'] };
  }

  /**
   * Lista as UFs do catálogo IBGE (sigla, nome, código).
   * @returns {object[]} UfDadosAbertosOutput do Java.
   */
  consultarUfs() {
    return this.c.ufs.map(([codigo, sigla, nome]) => ({ codigo, sigla, nome }));
  }

  /**
   * Lista os municípios de uma UF pelo código IBGE e nome, como no Java.
   * @param {string} siglaUf Sigla da UF (ex.: AC); UF desconhecida retorna lista vazia.
   * @returns {object[]} MunicipioDadosAbertosOutput do Java.
   */
  consultarMunicipiosPorSiglaUf(siglaUf) {
    const uf = this.c.ufs.find(([, sigla]) => sigla === siglaUf);
    if (!uf) return [];
    return this.c.municipios.filter(([, ufCd]) => ufCd === uf[0]).map(([codigo, , nome]) => ({ codigo, nome }));
  }

  /**
   * Consulta um NCM completo: hierarquia de descrições e alíquotas do IS.
   * @param {string} ncm Código NCM numérico (a consulta Java exige só dígitos).
   * @param {string} data Data AAAA-MM-DD de referência da vigência.
   * @returns {object} NcmDadosAbertosOutput do Java, com warningDadosSimulados quando cabível.
   * @throws {ValidationError} NCM inválido (422) ou inexistente na data (404).
   */
  consultarNcm(ncm, data) {
    if (ncm === undefined || ncm === null || ncm === '') throw new ValidationError('O campo NCM é obrigatório.', [{ field: 'ncm' }]);
    if (typeof ncm !== 'string' || !/^\d+$/.test(ncm)) throw new ValidationError('O campo NCM deve conter somente dígitos.', [{ field: 'ncm' }]);
    const dataOc = dataOcorrencia(data, 'data');
    const registro = this.ncmsPorCodigo.get(ncm);
    if (!registro || !vigente(registro[2], registro[3], dataOc)) {
      throw new ValidationError(`NCM não encontrada: ${ncm}.`, [{ field: 'ncm' }], 404, 'NCM_NAO_ENCONTRADA');
    }
    const adValorem = this.#aliquotaPorPrefixo(this.c.aliquotasAdValoremProduto, this.c.excecoesAdValoremProduto, this.aliquotasAdValoremPorId, ncm, dataOc);
    const adRem = this.#aliquotaPorPrefixo(this.c.aliquotasAdRemProduto, this.c.excecoesAdRemProduto, this.aliquotasAdRemPorId, ncm, dataOc);
    const tributado = adValorem !== null || adRem !== null;
    const resultado = {
      tributadoPeloImpostoSeletivo: tributado,
      temAliquotaAdValorem: adValorem !== null,
      temAliquotaAdRem: adRem !== null,
      aliquotaAdValorem: adValorem === null ? null : adValorem.valor,
      aliquotaAdRem: adRem === null ? null : adRem.valor,
      capitulo: this.#descricaoNivelNcm(ncm, 2, dataOc),
      posicao: this.#descricaoNivelNcm(ncm, 4, dataOc),
      subposicao: this.#descricaoNivelNcm(ncm, 6, dataOc),
      item: this.#descricaoNivelNcm(ncm, 7, dataOc),
      subitem: this.#descricaoNivelNcm(ncm, 8, dataOc),
      unidade: adRem === null ? null : adRem.unidade,
    };
    if (tributado && dataOc >= DATA_LIMITE_DADOS_SIMULADOS) resultado.warningDadosSimulados = 1;
    return resultado;
  }

  /**
   * Lista os NCMs completos (8 dígitos) vigentes na data, ordenados por código.
   * @param {string} data Data AAAA-MM-DD de referência.
   * @returns {object[]} Lista de NcmVigenciaOutput do Java.
   */
  consultarNcmsVigentes(data) {
    const dataOc = dataOcorrencia(data, 'data');
    return this.c.ncms.filter(n => n[0].length === 8 && vigente(n[2], n[3], dataOc))
      .map(n => ({ ncm: n[0], descricao: n[1] }));
  }

  /**
   * Consulta uma NBS completa: hierarquia de descrições e alíquota ad valorem do IS.
   * @param {string} nbs Código NBS numérico.
   * @param {string} data Data AAAA-MM-DD de referência da vigência.
   * @returns {object} NbsDadosAbertosOutput do Java, com warningDadosSimulados quando cabível.
   * @throws {ValidationError} NBS inválida (422) ou inexistente na data (404).
   */
  consultarNbs(nbs, data) {
    if (nbs === undefined || nbs === null || nbs === '') throw new ValidationError('O campo NBS é obrigatório.', [{ field: 'nbs' }]);
    if (typeof nbs !== 'string' || !/^\d+$/.test(nbs)) throw new ValidationError('O campo NBS deve conter somente dígitos.', [{ field: 'nbs' }]);
    const dataOc = dataOcorrencia(data, 'data');
    const registro = this.nbsPorCodigo.get(nbs);
    if (!registro || !vigente(registro[2], registro[3], dataOc)) {
      throw new ValidationError(`NBS não encontrada: ${nbs}.`, [{ field: 'nbs' }], 404, 'NBS_NAO_ENCONTRADA');
    }
    const adValorem = this.#aliquotaPorPrefixo(this.c.aliquotasAdValoremServico, this.c.excecoesAdValoremServico, this.aliquotasAdValoremPorId, nbs, dataOc);
    const tributado = adValorem !== null;
    const resultado = {
      tributadoPeloImpostoSeletivo: tributado,
      temAliquotaAdValorem: tributado,
      aliquotaAdValorem: adValorem === null ? null : adValorem.valor,
      capitulo: this.#descricaoNivelNbs(nbs, 5, dataOc),
      posicao: this.#descricaoNivelNbs(nbs, 6, dataOc),
      subposicao1: this.#descricaoNivelNbs(nbs, 7, dataOc),
      subposicao2: this.#descricaoNivelNbs(nbs, 8, dataOc),
      item: this.#descricaoNivelNbs(nbs, 9, dataOc),
    };
    if (tributado && dataOc >= DATA_LIMITE_DADOS_SIMULADOS) resultado.warningDadosSimulados = 1;
    return resultado;
  }

  /**
   * Lista as NBS completas (9 dígitos) vigentes na data, ordenadas por código.
   * @param {string} data Data AAAA-MM-DD de referência.
   * @returns {object[]} Lista de NbsListaDadosAbertosOutput do Java.
   */
  listarNbs(data) {
    const dataOc = dataOcorrencia(data, 'data');
    return this.c.nbsDescricoes.filter(n => n[0].length === 9 && vigente(n[2], n[3], dataOc))
      .map(n => ({ codigo: n[0], descricao: n[1] }));
  }

  /**
   * Lista as NBS aplicáveis a uma classificação tributária CBS/IBS na data.
   * Replica o Java: classificação sem nomenclatura NBS retorna vazio; sem
   * nenhum vínculo registrado, retorna todas as NBS; com vínculos, somente as
   * NBS vinculadas vigentes e sem exceção vigente.
   * @param {string} cClassTrib Código de 6 dígitos da classificação tributária.
   * @param {string} data Data AAAA-MM-DD de referência.
   * @returns {object[]} Lista de NbsListaDadosAbertosOutput do Java.
   * @throws {ValidationError} Classificação inexistente para CBS/IBS na data (404).
   */
  listarNbsAplicaveisPorClassificacao(cClassTrib, data) {
    const dataOc = dataOcorrencia(data, 'data');
    const classificacao = this.c.classificacoesCbsIbs.find(c => c[1] === cClassTrib
      && vigente(c[3], c[4], dataOc) && vigente(c[5], c[6], dataOc)
      && vigente(c[7], c[8], dataOc) && vigente(c[9], c[10], dataOc));
    if (!classificacao) {
      throw new ValidationError(`Classificação tributária não encontrada para CBS e IBS: ${cClassTrib}.`, [{ field: 'cClassTrib' }], 404, 'CLASSIFICACAO_NAO_ENCONTRADA');
    }
    if (classificacao[2] === null || !classificacao[2].includes('NBS')) return [];
    if (!this.c.nbsAplicaveis.some(n => n[2] === classificacao[0])) return this.listarNbs(dataOc);
    return this.c.nbsAplicaveis
      .filter(n => n[2] === classificacao[0] && vigente(n[3], n[4], dataOc)
        && !this.c.excecoesNbsAplicavel.some(e => e[1] === n[0] && vigente(e[2], e[3], dataOc)))
      .flatMap(n => {
        const nbs = this.nbsPorCodigo.get(n[1]);
        return nbs && nbs[0].length === 9 && vigente(nbs[2], nbs[3], dataOc) ? [[nbs[0], nbs[1]]] : [];
      })
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([codigo, descricao]) => ({ codigo, descricao }));
  }

  #descricaoNivelNcm(ncm, limite, data) {
    const registro = this.ncmsPorCodigo.get(ncm.slice(0, limite));
    return registro && vigente(registro[2], registro[3], data) ? descricaoNivel(registro[1]) : null;
  }

  #descricaoNivelNbs(nbs, limite, data) {
    const registro = this.nbsPorCodigo.get(nbs.slice(0, limite));
    return registro && vigente(registro[2], registro[3], data) ? descricaoNivel(registro[1]) : null;
  }

  /**
   * Replica a seleção hierárquica do Java: o vínculo usa o prefixo do código
   * consultado, exceções nos dois sentidos do prefixo eliminam o vínculo e a
   * alíquota do prefixo mais longo prevalece.
   * @param {Array} vinculos Linhas [id, codigo, idAliquota, inicio, fim].
   * @param {Array} excecoes Linhas [codigo, idVinculo, inicio, fim].
   * @param {Map} aliquotas Mapa id → {valor, unidade, tbto, inicio, fim}.
   * @param {string} codigo NCM ou NBS consultado.
   * @param {string} data Data já validada.
   * @returns {object|null} Alíquota vigente ou null.
   */
  #aliquotaPorPrefixo(vinculos, excecoes, aliquotas, codigo, data) {
    const candidatos = vinculos.filter(v => codigo.startsWith(v[1]) && vigente(v[3], v[4], data)
      && !excecoes.some(e => e[1] === v[0] && vigente(e[2], e[3], data)
        && (codigo.startsWith(e[0]) || v[1].startsWith(e[0]))))
      .sort((a, b) => b[1].length - a[1].length);
    for (const vinculo of candidatos) {
      const aliquota = aliquotas.get(vinculo[2]);
      if (aliquota && aliquota.tbto === TRIBUTO_IMPOSTO_SELETIVO && vigente(aliquota.inicio, aliquota.fim, data)) return aliquota;
    }
    return null;
  }
}
