/**
 * Porta os catálogos auxiliares e validadores restantes do DadosAbertosService Java.
 * Reproduz fundamentações legais, alíquotas por ente, grupos de DF-e e de
 * atores, nomenclatura por DF-e, redutores, transferências, validadores de
 * NBS/NCM aplicável e a versão da base, sobre os catálogos versionados gerados
 * por scripts/gerar-catalogo-flyway.mjs.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { dataReferencia, vigente } from './data-referencia.js';
import { normalizarSiglaDfe } from './classificacoes-tributarias.js';
import * as catalogoDadosAbertos from '../data/dados-abertos-catalogo.js';
import * as catalogoClassificacoes from '../data/classificacoes-catalogo.js';

const TRIBUTO = Object.freeze({ IS: 1, CBS: 2 });
const DATA_LIMITE_DADOS_SIMULADOS = '2027-01-01';
/** SiglasDFeEnum.NCM_APLICAVEL / NBS_APLICAVEL do Java. */
const DFE_NCM_APLICAVEL = new Set(['NFSE', 'NFE', 'NFCE']);
const DFE_NBS_APLICAVEL = new Set(['NFSE']);
/** NomenclaturaService.EXCEPTION_CLASSIFICACOES: anexo misto tratado por tipo de DF-e. */
const CLASSIFICACOES_EXCECAO = new Set(['200038', '515001']);
const SIGLAS_DFE = new Set(['NFEABI', 'NFE', 'NFCE', 'CTE', 'CTEOS', 'CTESIMPLIFICADO', 'BPE', 'BPETA', 'BPETM', 'NF3E', 'NFSE', 'NFSEVIA', 'NFCOM', 'DERE', 'DIR', 'DUIMP', 'NFAG', 'NFGAS']);

const semNulos = objeto => Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== null && valor !== undefined));
const normalizarSiglaSql = sigla => sigla.toUpperCase().replace(/[ \-_]/g, '');
const flagSqlite = (valor, padrao) => valor === null || valor === undefined ? padrao : valor !== 0;

/**
 * Serviço de domínio sem estado de requisição para os endpoints auxiliares de
 * dados abertos. Indexa os catálogos uma vez na construção; a versão da
 * aplicação e o ambiente são injetados pela Factory para manter o contrato
 * portável entre provedores.
 */
export class DadosAbertosAuxiliaresService {
  /**
   * @param {object} [deps] Colaboradores injetáveis.
   * @param {object} [deps.catalogo] Tabelas do dados-abertos-catalogo.js.
   * @param {object} [deps.classificacoes] Tabelas do classificacoes-catalogo.js.
   * @param {string} [deps.versaoApp] Versão da aplicação (package.json).
   * @param {string} [deps.ambiente] Nome do ambiente publicado em /versao.
   */
  constructor({ catalogo = catalogoDadosAbertos, classificacoes = catalogoClassificacoes, versaoApp = '0.0.0', ambiente = 'online' } = {}) {
    this.c = catalogo;
    this.versaoApp = versaoApp;
    this.ambiente = ambiente;
    const porId = (linhas, mapear) => new Map(linhas.map(linha => { const item = mapear(linha); return [item.id, item]; }));
    this.classificacoesPorId = porId(classificacoes.classificacoes,
      ([id, codigo, descricao, situacao, , nomenclatura, , , , , , inicio, fim]) => ({ id, codigo, descricao, situacao, nomenclatura, inicio, fim }));
    this.classificacoes = [...this.classificacoesPorId.values()];
    this.situacoesPorId = porId(classificacoes.situacoes,
      ([id, codigo, descricao, inicio, fim]) => ({ id, codigo, descricao, inicio, fim }));
    this.tributosSituacao = classificacoes.tributosSituacao.map(([situacao, tributo, inicio, fim]) => ({ situacao, tributo, inicio, fim }));
    this.tiposDfePorId = porId(classificacoes.tiposDfe, ([id, sigla, descricao, tipo]) => ({ id, sigla, descricao, tipo }));
    this.vinculosDfePorClassificacao = classificacoes.tiposDfeClassificacao
      .map(([classificacao, tipoDfe, inicio, fim]) => ({ classificacao, tipoDfe, inicio, fim }))
      .reduce((mapa, v) => mapa.set(v.classificacao, [...(mapa.get(v.classificacao) ?? []), v]), new Map());
    this.fundamentacoesPorId = porId(catalogo.fundamentacoesLegais,
      ([id, texto, textoCurto, referencia]) => ({ id, texto, textoCurto, referencia }));
    this.aliquotasPadraoPorReferencia = catalogo.aliquotasPadrao
      .map(([referencia, valor, municipio, uf, formaAplicacao, inicio, fim]) => ({ referencia, valor, municipio, uf, formaAplicacao, inicio, fim }))
      .reduce((mapa, a) => mapa.set(a.referencia, [...(mapa.get(a.referencia) ?? []), a]), new Map());
    this.excecoesNcmPorVinculo = catalogo.excecoesNcmAplicavel
      .map(([ncm, vinculo, inicio, fim]) => ({ ncm, vinculo, inicio, fim }))
      .reduce((mapa, e) => mapa.set(e.vinculo, [...(mapa.get(e.vinculo) ?? []), e]), new Map());
    this.excecoesNbsPorVinculo = catalogo.excecoesNbsAplicavel
      .map(([nbs, vinculo, inicio, fim]) => ({ nbs, vinculo, inicio, fim }))
      .reduce((mapa, e) => mapa.set(e.vinculo, [...(mapa.get(e.vinculo) ?? []), e]), new Map());
    this.nbsExiste = new Map(catalogo.nbsDescricoes.map(n => [n[0], n]));
  }

  /**
   * FundamentaçãoClassificacaoRepository.buscarTodas: vínculos vigentes na data,
   * ordenados pelo código da classificação, sem as do Imposto Seletivo.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object[]} FundamentacaoClassificacaoDadosAbertosOutput do Java.
   * @throws {ValidationError} Situação sem tributo vigente (404), como no Java.
   */
  consultarFundamentacoesLegais(data) {
    const dataRef = dataReferencia(data);
    return this.c.fundamentacoesClassificacao
      .filter(([, , inicio, fim]) => vigente(inicio, fim, dataRef))
      .map(([cltrId, fdlgId]) => {
        const classificacao = this.classificacoesPorId.get(cltrId);
        const fundamentacao = this.fundamentacoesPorId.get(fdlgId);
        const situacao = classificacao && this.situacoesPorId.get(classificacao.situacao);
        if (!classificacao || !situacao || !fundamentacao) return null;
        const vinculo = this.tributosSituacao.find(t => t.situacao === situacao.id && vigente(t.inicio, t.fim, dataRef));
        if (!vinculo) {
          throw new ValidationError(`Tributo da situação tributária não encontrado para a situação ${situacao.id} na data ${dataRef}.`, [], 404, 'TRIBUTO_SITUACAO_NAO_ENCONTRADO');
        }
        if (vinculo.tributo === TRIBUTO.IS) return null;
        return semNulos({
          codigoClassificacaoTributaria: classificacao.codigo,
          descricaoClassificacaoTributaria: classificacao.descricao,
          codigoSituacaoTributaria: situacao.codigo,
          descricaoSituacaoTributaria: situacao.descricao,
          conjuntoTributo: 'CBS e IBS',
          texto: fundamentacao.texto,
          textoCurto: fundamentacao.textoCurto,
          referenciaNormativa: fundamentacao.referencia,
        });
      })
      .filter(Boolean)
      .sort((a, b) => a.codigoClassificacaoTributaria < b.codigoClassificacaoTributaria ? -1 : a.codigoClassificacaoTributaria > b.codigoClassificacaoTributaria ? 1 : 0);
  }

  /**
   * AliquotaPadraoRepository.buscarAliquota: referência vigente do tributo com
   * LEFT JOIN da alíquota padrão do ente (UF ou município).
   * @param {number} idTributo 2=CBS (união), 3=IBS UF, 4=IBS município.
   * @param {string|number|null} codigoUf Código IBGE da UF ou null.
   * @param {string|number|null} codigoMunicipio Código IBGE do município ou null.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object} AliquotaDadosAbertosOutput + warningDadosSimulados.
   * @throws {ValidationError} Sem alíquota de referência vigente (404) ou parâmetro inválido (400).
   */
  consultarAliquota(idTributo, codigoUf, codigoMunicipio, data) {
    const dataRef = dataReferencia(data);
    const uf = idTributo === 3
      ? this.#inteiroObrigatorio(codigoUf, 'codigoUf')
      : this.#inteiroOpcional(codigoUf, 'codigoUf');
    const municipio = idTributo === 4
      ? this.#inteiroObrigatorio(codigoMunicipio, 'codigoMunicipio')
      : this.#inteiroOpcional(codigoMunicipio, 'codigoMunicipio');
    const referencia = this.c.aliquotasReferencia.find(([, , tbto, inicio, fim]) =>
      tbto === idTributo && vigente(inicio, fim, dataRef));
    if (!referencia) {
      throw new ValidationError(`Alíquota não encontrada para tributo ${idTributo}, UF ${uf}, município ${municipio} e data ${dataRef}.`, [], 404, 'ALIQUOTA_NAO_ENCONTRADA');
    }
    const padrao = (this.aliquotasPadraoPorReferencia.get(referencia[0]) ?? []).find(p =>
      vigente(p.inicio, p.fim, dataRef)
      && (municipio === null ? p.municipio === null : p.municipio === municipio)
      && (uf === null ? p.uf === null : p.uf === uf));
    const saida = semNulos({
      aliquotaReferencia: referencia[1],
      aliquotaPropria: padrao ? padrao.valor : null,
      formaAplicacao: padrao ? padrao.formaAplicacao : null,
    });
    if (dataRef >= DATA_LIMITE_DADOS_SIMULADOS) saida.warningDadosSimulados = 1;
    return saida;
  }

  /**
   * GrupoDfeRepository.buscarTiposDfeAgrupados: tipos vigentes agrupados por
   * grupo vigente, ordenados por id de grupo e id de tipo.
   * @param {string} [data] Data AAAA-MM-DD; ausente usa a data atual, como o Java.
   * @returns {object[]} GrupoDfeDadosAbertosOutput do Java.
   */
  consultarTiposDfeAgrupados(data) {
    const dataRef = data === undefined || data === null || data === ''
      ? new Date().toISOString().slice(0, 10)
      : dataReferencia(data);
    const grupos = [];
    for (const [grupoId, titulo, gInicio, gFim] of this.c.gruposDfe) {
      if (!vigente(gInicio, gFim, dataRef)) continue;
      const tipos = this.c.tiposDfeCompletos
        .filter(([, , , gid, , , , inicio, fim]) => gid === grupoId && vigente(inicio, fim, dataRef))
        .map(([ , sigla, descricao, , tipo, suportado, permiteNcmZero], indice) => ({
          codigo: normalizarSiglaDfe(sigla),
          titulo: descricao,
          modelo: tipo === null || tipo === undefined ? null : String(tipo),
          ordem: indice + 1,
          suportado: flagSqlite(suportado, true),
          permiteNcmZero: flagSqlite(permiteNcmZero, false),
        }));
      if (tipos.length) grupos.push(semNulos({ id: String(grupoId), titulo, tipos }));
    }
    return grupos.map((grupo, indice) => ({ ...grupo, ordem: indice + 1 }));
  }

  /**
   * GrupoAtorRepository.buscarAtoresAgrupados: atores vigentes agrupados por
   * grupo vigente, ordenados pelas colunas de ordem; filtro opcional de papel
   * pela existência de vínculo vigente em ATOR_CLASSIFICACAO.
   * @param {string} data Data AAAA-MM-DD.
   * @param {string} [papel] FORNECEDOR ou ADQUIRENTE (como o enum Java, maiúsculas).
   * @returns {object[]} GrupoAtorDadosAbertosOutput do Java.
   * @throws {ValidationError} Papel fora do enum (400), data inválida (422).
   */
  consultarAtoresAgrupados(data, papel) {
    const dataRef = dataReferencia(data);
    let papelBanco = null;
    if (papel !== undefined && papel !== null && papel !== '') {
      if (!['FORNECEDOR', 'ADQUIRENTE'].includes(papel)) {
        throw new ValidationError(`Papel de ator inválido: ${papel}. Use FORNECEDOR ou ADQUIRENTE.`, [{ field: 'papel' }], 400, 'CAMPO_INVALIDO');
      }
      papelBanco = papel === 'FORNECEDOR' ? 'Fornecedor' : 'Adquirente';
    }
    const admitido = atorId => papelBanco === null || this.c.atorClassificacao
      .some(([, ator, papelAtor, inicio, fim]) => ator === atorId && papelAtor === papelBanco && vigente(inicio, fim, dataRef));
    const grupos = [];
    for (const [grupoId, descricaoGrupo, ordemGrupo, gInicio, gFim] of this.c.gruposAtor) {
      if (!vigente(gInicio, gFim, dataRef)) continue;
      const atores = this.c.atores
        .filter(([id, , gid, , inicio, fim]) => gid === grupoId && vigente(inicio, fim, dataRef) && admitido(id))
        .map(([id, descricao, , ordem]) => ({ id, descricao, ordem }));
      if (atores.length) grupos.push({ id: grupoId, descricao: descricaoGrupo, ordem: ordemGrupo, atores });
    }
    return grupos;
  }

  /**
   * NomenclaturaService.determinarNomenclatura + saída do controller: SEM, NCM,
   * NBS, MISTO ou as exceções do Anexo IX por tipo de DF-e.
   * @param {string} siglaDfe Sigla do DF-e em qualquer formato.
   * @param {string} cClassTrib Código da classificação tributária CBS/IBS.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {object} NomenclaturaDadosAbertosOutput do Java.
   * @throws {ValidationError} Classificação inexistente (404) antes de sigla inválida (422), como no Java.
   */
  consultarNomenclatura(siglaDfe, cClassTrib, data) {
    const dataRef = dataReferencia(data);
    const classificacao = this.#buscarClassificacaoCbsIbs(cClassTrib, dataRef);
    const chave = normalizarSiglaDfe(siglaDfe);
    if (!SIGLAS_DFE.has(chave)) {
      throw new ValidationError(`Sigla DFe inválida: ${siglaDfe}`, [{ field: 'siglaDfe' }], 422, 'SIGLA_DFE_NAO_ENCONTRADA');
    }
    const compativel = (this.vinculosDfePorClassificacao.get(classificacao.id) ?? [])
      .filter(v => vigente(v.inicio, v.fim, dataRef) && this.tiposDfePorId.has(v.tipoDfe))
      .some(v => normalizarSiglaSql(this.tiposDfePorId.get(v.tipoDfe).sigla) === chave);
    let nomenclatura = 'SEM';
    if (compativel) {
      const temNcm = this.#temVinculo(this.c.ncmAplicaveis, 2, classificacao.id, dataRef);
      const temNbs = this.#temVinculo(this.c.nbsAplicaveis, 2, classificacao.id, dataRef);
      nomenclatura = this.#resultadoNomenclatura(chave, cClassTrib, temNcm, temNbs);
    }
    const sem = nomenclatura === 'SEM';
    return {
      siglaDfe,
      cClassTrib,
      data: dataRef,
      nomenclatura,
      obrigatorio: !sem,
      ncmOpcional: sem && (chave === 'NFE' || chave === 'NFCE'),
      nbsOpcional: sem && chave === 'NFSE',
    };
  }

  /** NomenclaturaService.determinarResultado: exceções do Anexo IX e união NCM/NBS por DF-e. */
  #resultadoNomenclatura(chave, cClassTrib, temNcm, temNbs) {
    if (CLASSIFICACOES_EXCECAO.has(cClassTrib)) {
      if (chave === 'NFE' || chave === 'NFCE') return 'EXCECAO_NCM';
      if (chave === 'NFSE') return 'EXCECAO_NBS';
      return 'SEM';
    }
    if (DFE_NCM_APLICAVEL.has(chave) && !DFE_NBS_APLICAVEL.has(chave)) return temNcm ? 'NCM' : 'SEM';
    if (DFE_NBS_APLICAVEL.has(chave)) {
      if (temNcm && temNbs) return 'MISTO';
      if (temNcm) return 'NCM';
      if (temNbs) return 'NBS';
    }
    return 'SEM';
  }

  /** EXISTS vínculo vigente da classificação na tabela (posição 2 = coluna CLTR_ID). */
  #temVinculo(vinculos, _pos, idClassificacao, data) {
    return vinculos.some(v => v[2] === idClassificacao && vigente(v[3], v[4], data));
  }

  /** RedutorCompraGovernamentalRepository.buscarTodos: todas as linhas por início de vigência. */
  consultarRedutoresCompraGovernamental() {
    return this.c.redutoresCompraGovernamental.map(([valor, inicioVigencia, fimVigencia]) =>
      semNulos({ valor, inicioVigencia, fimVigencia }));
  }

  /** TransferenciaCBSRepository.buscarTodos: todas as linhas por início de vigência. */
  consultarTransferenciasCBS() {
    return this.c.transferenciasCbs.map(([valor, inicioVigencia, fimVigencia]) =>
      semNulos({ valor, inicioVigencia, fimVigencia }));
  }

  /** Lista fixa do DadosAbertosService Java (cronograma de transição do IBS). */
  consultarTransferenciasIBS() {
    return [
      { valor: 0, inicioVigencia: '2026-01-01', fimVigencia: '2026-12-31' },
      { valor: 100, inicioVigencia: '2027-01-01' },
    ];
  }

  /**
   * Códigos de classificações CBS/IBS aplicáveis a uma NBS: vínculos vigentes
   * sem exceção seguidos das classificações de serviço sem nenhum vínculo.
   * @param {string} nbs Código NBS.
   * @param {string} data Data AAAA-MM-DD.
   * @returns {string[]} Lista de códigos cClassTrib (List<String> do Java).
   * @throws {ValidationError} NBS inexistente na data (404).
   */
  listarClassificacaoAplicavelPorNbs(nbs, data) {
    const dataRef = dataReferencia(data);
    const registro = this.nbsExiste.get(nbs);
    if (!registro || !vigente(registro[2], registro[3], dataRef)) {
      throw new ValidationError(`NBS não encontrada: ${nbs}.`, [{ field: 'nbs' }], 404, 'NBS_NAO_ENCONTRADA');
    }
    const vinculados = this.c.nbsAplicaveis
      .filter(n => n[1] === nbs && vigente(n[3], n[4], dataRef)
        && !(this.excecoesNbsPorVinculo.get(n[0]) ?? []).some(e => vigente(e.inicio, e.fim, dataRef)))
      .flatMap(n => {
        const c = this.classificacoesPorId.get(n[2]);
        return c && vigente(c.inicio, c.fim, dataRef) ? [c.codigo] : [];
      });
    const comVinculo = new Set(this.c.nbsAplicaveis
      .filter(n => vigente(n[3], n[4], dataRef)).map(n => n[2]));
    const semVinculo = this.classificacoes
      .filter(c => c.nomenclatura?.includes('NBS') && vigente(c.inicio, c.fim, dataRef) && !comVinculo.has(c.id))
      .map(c => c.codigo);
    return [...vinculados, ...semVinculo];
  }

  /**
   * Validador NBS aplicável: classificação com anexo exige a NBS presente e não
   * excepcionada; sem anexo, qualquer NBS completa é aceita (valido=true).
   * @param {string} cClassTrib Código da classificação tributária CBS/IBS.
   * @param {string} nbs NBS completa (9 dígitos).
   * @param {string} data Data AAAA-MM-DD do fato gerador.
   * @returns {object} NbsAplicavelOutput do Java {cClassTrib, nbs, dataOcorrenciaFatoGerador, valido}.
   */
  validarNbsAplicavel(cClassTrib, nbs, data) {
    if (nbs === undefined || nbs === null) throw new ValidationError('O campo NBS é obrigatório.', [{ field: 'nbs' }]);
    if (!/^\d+$/.test(nbs)) throw new ValidationError('O campo NBS deve conter somente dígitos.', [{ field: 'nbs' }]);
    if (nbs.length !== 9) throw new ValidationError('O campo NBS deve ter exatamente 9 dígitos.', [{ field: 'nbs' }]);
    const dataRef = dataReferencia(data, 'dataOcorrenciaFatoGerador');
    const classificacao = this.#buscarClassificacaoCbsIbs(cClassTrib, dataRef);
    const valido = !this.c.nbsAplicaveis.some(v => v[2] === classificacao.id && vigente(v[3], v[4], dataRef))
      || this.#aceitaAplicavel(this.c.nbsAplicaveis, this.excecoesNbsPorVinculo, nbs, classificacao.id, dataRef);
    return { cClassTrib, nbs, dataOcorrenciaFatoGerador: dataRef, valido };
  }

  /**
   * Validador NCM aplicável: mesma tabela-verdade A/E/S do Java para o anexo NCM.
   * @param {string} cClassTrib Código da classificação tributária CBS/IBS.
   * @param {string} ncm NCM completo (8 dígitos).
   * @param {string} data Data AAAA-MM-DD do fato gerador.
   * @returns {object} NcmAplicavelOutput do Java {cClassTrib, ncm, dataOcorrenciaFatoGerador, valido}.
   */
  validarNcmAplicavel(cClassTrib, ncm, data) {
    if (ncm === undefined || ncm === null) throw new ValidationError('O campo NCM é obrigatório.', [{ field: 'ncm' }]);
    if (!/^\d+$/.test(ncm)) throw new ValidationError('O campo NCM deve conter somente dígitos.', [{ field: 'ncm' }]);
    if (ncm.length !== 8) throw new ValidationError('O campo NCM deve ter exatamente 8 dígitos.', [{ field: 'ncm' }]);
    const dataRef = dataReferencia(data, 'dataOcorrenciaFatoGerador');
    const classificacao = this.#buscarClassificacaoCbsIbs(cClassTrib, dataRef);
    const valido = !this.c.ncmAplicaveis.some(v => v[2] === classificacao.id && vigente(v[3], v[4], dataRef))
      || this.#aceitaAplicavel(this.c.ncmAplicaveis, this.excecoesNcmPorVinculo, ncm, classificacao.id, dataRef);
    return { cClassTrib, ncm, dataOcorrenciaFatoGerador: dataRef, valido };
  }

  /**
   * Tabela-verdade do Java: aceita quando existe vínculo vigente por prefixo (A)
   * e, havendo exceção vigente cobrindo o código (E), outro vínculo vigente sem
   * exceção vigente cobre o código (S). Rejeita quando !A ou (E e !S).
   */
  #aceitaAplicavel(vinculos, excecoesPorVinculo, codigo, idClassificacao, data) {
    const cobre = v => v[2] === idClassificacao && codigo.startsWith(v[1]);
    const vigentes = vinculos.filter(v => cobre(v) && vigente(v[3], v[4], data));
    const A = vigentes.length > 0;
    const E = vinculos.some(v => cobre(v)
      && (excecoesPorVinculo.get(v[0]) ?? []).some(e => codigo.startsWith(e.ncm ?? e.nbs ?? e[0]) && vigente(e.inicio, e.fim, data)));
    const S = vigentes.some(v => !(excecoesPorVinculo.get(v[0]) ?? []).some(e => vigente(e.inicio, e.fim, data)));
    return A && (!E || S);
  }

  /**
   * Versão da aplicação e da base (VERSAO_BASE_DADO, última linha por ID).
   * @returns {object} VersaoOutput do Java.
   * @throws {ValidationError} Base sem versão registrada (500), como o IllegalStateException do Java.
   */
  consultarVersao() {
    const ultima = this.c.versaoBaseDados[this.c.versaoBaseDados.length - 1];
    if (!ultima) throw new ValidationError('Nenhuma versão de base de dados encontrada.', [], 500, 'INTERNAL_ERROR');
    const versaoApp = this.versaoApp;
    const indice = versaoApp ? versaoApp.indexOf('-SNAPSHOT-') : -1;
    return {
      versaoApp: indice >= 0 && indice + 10 < versaoApp.length ? versaoApp.substring(indice + 1) : versaoApp,
      descricaoVersaoApp: versaoApp,
      versaoDb: ultima[3],
      descricaoVersaoDb: ultima[2],
      dataVersaoDb: ultima[1],
      ambiente: this.ambiente,
    };
  }

  /**
   * ClassificacaoTributariaRepository.buscarClassificacaoTributaria com tributo
   * CBS (id 2): classificação, situação, vínculo e tributo vigentes na data.
   * @param {string} cClassTrib Código da classificação.
   * @param {string} dataRef Data já validada.
   * @returns {object} {id, codigo, nomenclatura} da primeira linha.
   */
  #buscarClassificacaoCbsIbs(cClassTrib, dataRef) {
    const linha = this.c.classificacoesCbsIbs.find(c => c[1] === cClassTrib
      && vigente(c[3], c[4], dataRef) && vigente(c[5], c[6], dataRef)
      && vigente(c[7], c[8], dataRef) && vigente(c[9], c[10], dataRef));
    if (!linha) {
      throw new ValidationError(`Classificação tributária não encontrada para código ${cClassTrib} e data ${dataRef} (CBS e IBS)`, [{ field: 'cClassTrib' }], 404, 'CLASSIFICACAO_NAO_ENCONTRADA');
    }
    return { id: linha[0], codigo: linha[1], nomenclatura: linha[2] };
  }

  #inteiroObrigatorio(valor, campo) {
    if (valor === undefined || valor === null || valor === '') {
      throw new ValidationError(`O parâmetro ${campo} é obrigatório.`, [{ field: campo }], 422, 'CAMPO_OBRIGATORIO');
    }
    return this.#inteiroOpcional(valor, campo);
  }

  #inteiroOpcional(valor, campo) {
    if (valor === undefined || valor === null || valor === '') return null;
    if (!/^\d{1,18}$/.test(String(valor))) {
      throw new ValidationError(`O parâmetro ${campo} deve ser numérico.`, [{ field: campo }], 400, 'CAMPO_INVALIDO');
    }
    return Number(valor);
  }
}
