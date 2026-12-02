/**
 * Resolve os recursos GET de /calculadora/dados-abertos/ para operações de domínio.
 * Concentra a tabela de rotas (estáticas e com parâmetros de caminho) fora do
 * transporte Fetch, para que novas consultas sejam acrescentadas sem ampliar
 * a complexidade de application.js.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from '../domain/validation-error.js';

/** Cache-Control dos recursos que o Java publica com CacheControl.maxAge(1h).cachePublic(). */
export const CACHE_DADOS_ABERTOS = 'public, max-age=3600';

/** Segmentos literais com rota própria; não podem cair nas rotas paramétricas. */
const RESERVADOS = new Set(['por-atores', 'nbs', 'nbs-aplicavel', 'ncm-aplicavel']);

const segmento = valor => {
  try { return decodeURIComponent(valor); } catch { throw new ValidationError('Parâmetro de caminho inválido.', [], 400, 'INVALID_PATH'); }
};

/**
 * Cria o resolvedor de rotas com os serviços compostos pela Factory.
 * @param {object} servicos Serviços de domínio.
 * @param {import('../domain/dados-abertos.js').DadosAbertosService} servicos.dadosAbertosService Localidades e nomenclaturas.
 * @param {import('../domain/classificacoes-tributarias.js').ClassificacoesTributariasService} servicos.classificacoesService Situações e classificações.
 * @returns {function(string, function(string): (string|undefined)): ({executar: function(): *, cache?: boolean, warning?: function(): (number|undefined)}|undefined)}
 *   Resolve recurso e leitor de query string para a operação; undefined quando inexistente.
 * @example
 * const resolver = criarRotasDadosAbertos(servicos);
 * resolver('classificacoes-tributarias/cbs-ibs/000', nome => params.get(nome))?.executar();
 */
export function criarRotasDadosAbertos({ dadosAbertosService, classificacoesService, auxiliaresService }) {
  const estaticas = {
    'ufs': { fn: () => dadosAbertosService.consultarUfs(), cache: true },
    'ufs/municipios': { fn: p => dadosAbertosService.consultarMunicipiosPorSiglaUf(p('siglaUf')), cache: true },
    'ncm': { fn: p => dadosAbertosService.consultarNcm(p('ncm'), p('data')) },
    'ncm/vigentes': { fn: p => dadosAbertosService.consultarNcmsVigentes(p('data')), cache: true },
    'nbs': { fn: p => dadosAbertosService.consultarNbs(p('nbs'), p('data')) },
    'nbs/lista': { fn: p => dadosAbertosService.listarNbs(p('data')) },
    'nbs-aplicaveis': { fn: p => dadosAbertosService.listarNbsAplicaveisPorClassificacao(p('cClassTrib'), p('data')) },
    'situacoes-tributarias/cbs-ibs': { fn: p => classificacoesService.consultarCstsComClassificacoesCbsIbs(p('siglaDfe'), p('data')), cache: true },
    'situacoes-tributarias/is': { fn: p => classificacoesService.consultarCstsComClassificacoesIs(p('siglaDfe'), p('data')), cache: true },
    'situacoes-tributarias/imposto-seletivo': { fn: p => classificacoesService.consultarSituacoesTributariasImpostoSeletivo(p('data')) },
    'classificacoes-tributarias/cbs-ibs': { fn: p => classificacoesService.consultarClassificacoesCbsIbs(p('data')) },
    'classificacoes-tributarias/cbs-ibs/por-atores': { fn: p => classificacoesService.consultarClassificacoesCbsIbsPorAtores(p('data'), { fornecedor: p('fornecedor'), adquirente: p('adquirente'), siglaDfe: p('siglaDfe') }) },
    'classificacoes-tributarias/nbs': { fn: p => auxiliaresService.listarClassificacaoAplicavelPorNbs(p('nbs'), p('data')) },
    'classificacoes-tributarias/nbs-aplicavel': { fn: p => auxiliaresService.validarNbsAplicavel(p('cClassTrib'), p('nbs'), p('dataOcorrenciaFatoGerador')), cache: true },
    'classificacoes-tributarias/ncm-aplicavel': { fn: p => auxiliaresService.validarNcmAplicavel(p('cClassTrib'), p('ncm'), p('dataOcorrenciaFatoGerador')), cache: true },
    'classificacoes-tributarias/imposto-seletivo': { fn: p => classificacoesService.consultarClassificacoesImpostoSeletivo(p('data')), warning: p => classificacoesService.warningDadosSimulados(p('data')) },
    'fundamentacoes-legais': { fn: p => auxiliaresService.consultarFundamentacoesLegais(p('data')) },
    'aliquota-uniao': { fn: p => auxiliaresService.consultarAliquota(2, null, null, p('data')) },
    'aliquota-uf': { fn: p => auxiliaresService.consultarAliquota(3, p('codigoUf'), null, p('data')) },
    'aliquota-municipio': { fn: p => auxiliaresService.consultarAliquota(4, null, p('codigoMunicipio'), p('data')) },
    'dfe/grupos': { fn: p => auxiliaresService.consultarTiposDfeAgrupados(p('data')), cache: true },
    'ator/grupos': { fn: p => auxiliaresService.consultarAtoresAgrupados(p('data'), p('papel')), cache: true },
    'redutores-compra-governamental': { fn: () => auxiliaresService.consultarRedutoresCompraGovernamental(), cache: true },
    'transferencias-cbs': { fn: () => auxiliaresService.consultarTransferenciasCBS(), cache: true },
    'transferencias-ibs': { fn: () => auxiliaresService.consultarTransferenciasIBS(), cache: true },
    'versao': { fn: () => auxiliaresService.consultarVersao() },
  };
  /* Ordem de avaliação reproduz a precedência de literais do Spring MVC. */
  const parametricas = [
    [/^classificacoes-tributarias\/cbs-ibs\/class-trib\/([^/]+)$/, ([c], p) => classificacoesService.consultarClassificacaoCbsIbsPorCodigo(c, p('data'))],
    [/^classificacoes-tributarias\/is\/class-trib\/([^/]+)$/, ([c], p) => classificacoesService.consultarClassificacaoIsPorCodigo(c, p('data'))],
    [/^classificacoes-tributarias\/imposto-seletivo\/([^/]+)$/, ([cst], p) => classificacoesService.consultarClassificacoesPorCst(cst, 'is', p('data'))],
    [/^nomenclatura\/([^/]+)\/([^/]+)$/, ([sigla, c], p) => auxiliaresService.consultarNomenclatura(sigla, c, p('data')), true],
    [/^classificacoes-tributarias\/cbs-ibs\/([^/]+)\/([^/]+)$/, ([sigla, c], p) => classificacoesService.consultarValidadeDfe(sigla, c, p('data'))],
    [/^classificacoes-tributarias\/cbs-ibs\/([^/]+)$/, ([cst], p) => classificacoesService.consultarClassificacoesPorCst(cst, 'cbsIbs', p('data'))],
    [/^classificacoes-tributarias\/([^/]+)$/, ([id], p) => classificacoesService.consultarClassificacoesPorIdSituacao(id, p('data'))],
  ];

  return (recurso, parametro) => {
    const estatica = estaticas[recurso];
    if (estatica) return { executar: () => estatica.fn(parametro), cache: estatica.cache, warning: estatica.warning && (() => estatica.warning(parametro)) };
    for (const [padrao, fn, cache] of parametricas) {
      const encontrado = padrao.exec(recurso);
      if (!encontrado) continue;
      const valores = encontrado.slice(1).map(segmento);
      if (valores.some(v => RESERVADOS.has(v))) return undefined;
      return { executar: () => fn(valores, parametro), cache: cache === true };
    }
    return undefined;
  };
}
