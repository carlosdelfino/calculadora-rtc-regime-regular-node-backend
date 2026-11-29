/**
 * Porta o PedagioService Java: rateio de CBS e IBS por trecho geográfico.
 * Reproduz o ratearValorFiscal (maior resto), a alíquota efetiva informativa em
 * quatro casas e o catálogo UF/município/alíquota extraído do Flyway SQL.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { FiscalDecimal } from './fiscal-decimal.js';
import { ValidationError } from './validation-error.js';
import { ufPorSigla, ufDoMunicipio } from '../data/localidades.js';
import { tributos, aliquotasReferencia, aliquotasPadrao } from '../data/aliquotas-padrao.js';

const U12 = 10n ** 12n;
const CENTAVO36 = 10n ** 34n;
const ESCALA36 = 10n ** 36n;
const CENTESIMO4 = 10n ** 8n;
const LIMITE_DADOS_SIMULADOS = '2027-01-01';

function roundHalfEven(value, quantum) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  let q = absolute / quantum;
  const r = absolute % quantum;
  if (r * 2n > quantum || (r * 2n === quantum && q % 2n !== 0n)) q += 1n;
  return negative ? -q : q;
}

/**
 * Rateio de valor fiscal em parcelas cuja soma fecha com o total (maior resto).
 * O total é a soma exata das parcelas arredondada uma vez (HALF_EVEN, 2 casas);
 * cada parcela é truncada no centavo e os centavos faltantes vão, um a um, às
 * parcelas de maior resto, com empate resolvido pela menor posição da lista.
 * @param {bigint[]} parcelasExatas Parcelas em unidades de 10^-36 reais.
 * @returns {{totalCents: bigint, parcelasCents: bigint[]}} Centavos por parcela.
 */
function ratearValorFiscal(parcelasExatas) {
  const totalCents = roundHalfEven(parcelasExatas.reduce((a, b) => a + b, 0n), CENTAVO36);
  const parcelasCents = parcelasExatas.map(exata => exata / CENTAVO36);
  const restos = parcelasExatas.map((exata, i) => exata - parcelasCents[i] * CENTAVO36);
  const ordem = parcelasExatas.map((_, i) => i).sort((a, b) => (restos[b] > restos[a] ? 1 : restos[b] < restos[a] ? -1 : a - b));
  const faltantes = Number(totalCents - parcelasCents.reduce((a, b) => a + b, 0n));
  for (let k = 0; k < faltantes; k++) parcelasCents[ordem[k % ordem.length]] += 1n;
  return { totalCents, parcelasCents };
}

const campoMonetario = value => ['string', 'number'].includes(typeof value) && /^\d{1,13}(\.\d{1,2})?$/.test(String(value));
const campoExtensao = value => ['string', 'number'].includes(typeof value) && /^-?\d{1,18}(\.\d{1,12})?$/.test(String(value));

function validarEntrada(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Informe um objeto JSON.');
  const campos = ['dataHoraEmissao', 'codigoMunicipioOrigem', 'ufMunicipioOrigem', 'cst', 'cClassTrib', 'baseCalculo', 'trechos'];
  const unknown = Object.keys(input).filter(field => !campos.includes(field));
  if (unknown.length) throw new ValidationError('Existem campos desconhecidos.', unknown.map(field => ({ field })));
  if (typeof input.dataHoraEmissao !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(input.dataHoraEmissao) || Number.isNaN(Date.parse(input.dataHoraEmissao))) {
    throw new ValidationError('Informe dataHoraEmissao no formato UTC com fuso (ex.: 2026-06-03T03:00:00-03:00).', [{ field: 'dataHoraEmissao' }]);
  }
  if (!Number.isInteger(input.codigoMunicipioOrigem) || input.codigoMunicipioOrigem < 0 || input.codigoMunicipioOrigem > 9999999) {
    throw new ValidationError('Código do município de origem deve ser inteiro entre 0 e 9999999.', [{ field: 'codigoMunicipioOrigem' }]);
  }
  if (typeof input.ufMunicipioOrigem !== 'string' || input.ufMunicipioOrigem.length !== 2) throw new ValidationError('UF do município de origem deve ter 2 letras.', [{ field: 'ufMunicipioOrigem' }]);
  if (typeof input.cst !== 'string' || input.cst.length !== 3) throw new ValidationError('CST deve ter 3 caracteres.', [{ field: 'cst' }]);
  if (typeof input.cClassTrib !== 'string' || input.cClassTrib.length !== 6) throw new ValidationError('cClassTrib deve ter 6 caracteres.', [{ field: 'cClassTrib' }]);
  if (!campoMonetario(input.baseCalculo)) throw new ValidationError('Base de cálculo deve ser decimal não negativo com até 13 inteiros e 2 decimais.', [{ field: 'baseCalculo' }]);
  if (!Array.isArray(input.trechos) || input.trechos.length === 0) throw new ValidationError('Informe ao menos um trecho.', [{ field: 'trechos' }]);
  input.trechos.forEach((trecho, i) => {
    const prefixo = `trechos[${i}]`;
    if (!trecho || typeof trecho !== 'object' || Array.isArray(trecho)) throw new ValidationError('Trecho deve ser um objeto.', [{ field: prefixo }]);
    const estrangeiros = Object.keys(trecho).filter(field => !['numero', 'municipio', 'uf', 'extensao'].includes(field));
    if (estrangeiros.length) throw new ValidationError('Trecho possui campos desconhecidos.', estrangeiros.map(field => ({ field: `${prefixo}.${field}` })));
    if (!Number.isInteger(trecho.numero) || trecho.numero < 1) throw new ValidationError('Número do trecho deve ser inteiro a partir de 1.', [{ field: `${prefixo}.numero` }]);
    if (!Number.isInteger(trecho.municipio) || trecho.municipio < 0 || trecho.municipio > 9999999) throw new ValidationError('Município do trecho deve ser inteiro entre 0 e 9999999.', [{ field: `${prefixo}.municipio` }]);
    if (typeof trecho.uf !== 'string' || trecho.uf.length !== 2) throw new ValidationError('UF do trecho deve ter 2 letras.', [{ field: `${prefixo}.uf` }]);
    if (!campoExtensao(trecho.extensao)) throw new ValidationError('Extensão do trecho deve ser decimal com até 18 inteiros e 12 decimais.', [{ field: `${prefixo}.extensao` }]);
  });
}

function ufCodigo(sigla, field) {
  const codigo = ufPorSigla.get(String(sigla).toUpperCase());
  if (codigo === undefined) throw new ValidationError(`UF não encontrada: ${sigla}.`, [{ field }], 404, 'UF_NAO_ENCONTRADA');
  return codigo;
}

function validarMunicipio(codigo, siglaUf, field) {
  const ufReal = ufDoMunicipio.get(codigo);
  if (ufReal === undefined) throw new ValidationError(`Município não encontrado: ${codigo}.`, [{ field }], 404, 'MUNICIPIO_NAO_ENCONTRADO');
  if (ufReal !== ufPorSigla.get(String(siglaUf).toUpperCase())) throw new ValidationError(`Município ${codigo} não pertence à UF ${siglaUf}.`, [{ field }], 404, 'MUNICIPIO_NAO_PERTENCE_UF');
}

/**
 * Compõe alíquota de referência com a alíquota padrão, como AliquotaResultadoDTO.
 * ACRESCIMO soma, DECRESCIMO subtrai e SUBSTITUICAO substitui o valor de referência.
 * @param {number} tributo Código do tributo (TributoEnum do Java).
 * @param {string} dataFatoGerador Data local AAAA-MM-DD para o filtro de vigência.
 * @param {number} [codigoUf] Código IBGE da UF quando a busca é estadual.
 * @param {number} [codigoMunicipio] Código IBGE do município quando a busca é municipal.
 * @returns {bigint} Alíquota aplicável em pontos percentuais (unidades de 10^-12).
 * @throws {ValidationError} Alíquota de referência fora de vigência (404) ou forma de aplicação não tratada (422).
 */
function buscarAliquota(tributo, dataFatoGerador, codigoUf, codigoMunicipio) {
  const referencia = aliquotasReferencia.find(r => r.tributo === tributo && r.inicio <= dataFatoGerador && (r.fim === null || r.fim >= dataFatoGerador));
  if (!referencia) throw new ValidationError('Alíquota de referência não encontrada para a data do fato gerador.', [{ field: 'dataHoraEmissao' }], 404, 'ALIQUOTA_NAO_ENCONTRADA');
  const padrao = aliquotasPadrao.find(p => p.tributo === tributo
    && (codigoMunicipio === undefined ? p.municipio === null : p.municipio === codigoMunicipio)
    && (codigoUf === undefined ? p.uf === null : p.uf === codigoUf)
    && p.inicio <= dataFatoGerador && (p.fim === null || p.fim >= dataFatoGerador));
  let aplicavel = FiscalDecimal.units(referencia.valor, 'aliquota');
  if (padrao) {
    const valorPadrao = FiscalDecimal.units(padrao.valor, 'aliquota');
    if (padrao.formaAplicacao === 'ACRESCIMO') aplicavel += valorPadrao;
    else if (padrao.formaAplicacao === 'DECRESCIMO') aplicavel -= valorPadrao;
    else if (padrao.formaAplicacao !== 'SUBSTITUICAO') throw new ValidationError('Forma de aplicação de alíquota não tratada.', [], 422, 'FORMA_APLICACAO_NAO_TRATADA');
    else aplicavel = valorPadrao;
  }
  if (aplicavel < 0n) throw new ValidationError('Alíquota aplicável negativa.', [], 422, 'ALIQUOTA_NEGATIVA');
  return aplicavel;
}

const numero = units => Number(units) / 1e12;

/**
 * Serviço de domínio sem estado, composto pela Factory.
 * Replica o cálculo Java sem depender de banco: os catálogos de localidades e
 * alíquotas são dados versionados extraídos das migrações Flyway.
 */
export class PedagioService {
  /**
   * Descreve o contrato do endpoint para o OpenAPI e para a documentação.
   * @returns {{trecho: string[], catalogo: string}} Campos de cada trecho e vigência do catálogo.
   */
  describe() {
    return { trecho: ['numero', 'municipio', 'uf', 'extensao'], catalogo: 'alíquotas de referência vigentes somente em 2026 (após V0053)' };
  }

  /**
   * Rateia CBS, IBS estadual e IBS municipal pelos trechos informados.
   * Trechos são ordenados pelo número; cada tributo usa sua alíquota de referência.
   * @param {object} input PedagioInput do Java (dataHoraEmissao, origem, cst, cClassTrib, baseCalculo, trechos).
   * @returns {object} PedagioOutput com trechos, totais e warningDadosSimulados (1 quando a data é a partir de 2027-01-01, ainda que o catálogo vigente rejeite).
   * @throws {ValidationError} Estrutura inválida (422), número duplicado (422), entidade inexistente ou alíquota fora de vigência (404).
   * @example service.calculate({ dataHoraEmissao: '2026-06-03T03:00:00-03:00', ufMunicipioOrigem: 'AC', codigoMunicipioOrigem: 1200013, cst: '000', cClassTrib: '000002', baseCalculo: 200, trechos: [{ numero: 1, uf: 'AC', municipio: 1200013, extensao: 10 }] })
   */
  calculate(input) {
    validarEntrada(input);
    const vistos = new Set();
    for (const trecho of input.trechos) {
      if (vistos.has(trecho.numero)) throw new ValidationError(`Número de trecho duplicado: ${trecho.numero}.`, [{ field: 'trechos' }]);
      vistos.add(trecho.numero);
    }
    validarMunicipio(input.codigoMunicipioOrigem, input.ufMunicipioOrigem, 'codigoMunicipioOrigem');
    input.trechos.forEach((trecho, i) => validarMunicipio(trecho.municipio, trecho.uf, `trechos[${i}].municipio`));

    const dataFatoGerador = input.dataHoraEmissao.slice(0, 10);
    const base12 = FiscalDecimal.units(input.baseCalculo, 'baseCalculo');
    const trechos = [...input.trechos].sort((a, b) => a.numero - b.numero).map(trecho => ({ ...trecho, ext12: FiscalDecimal.units(trecho.extensao, 'trechos.extensao') }));
    const extensaoTotal12 = trechos.reduce((total, trecho) => total + trecho.ext12, 0n);
    if (extensaoTotal12 === 0n) throw new ValidationError('Extensão total não pode ser zero.', [{ field: 'trechos' }], 422, 'EXTENSAO_TOTAL_ZERO');

    const aliquotas = trechos.map(trecho => ({
      cbs: buscarAliquota(tributos.CBS, dataFatoGerador),
      ibsEstadual: buscarAliquota(tributos.IBS_ESTADUAL, dataFatoGerador, ufCodigo(trecho.uf, 'trechos.uf')),
      ibsMunicipal: buscarAliquota(tributos.IBS_MUNICIPAL, dataFatoGerador, undefined, trecho.municipio),
    }));

    const ratear = tributo => {
      const parcelas = trechos.map((trecho, i) => base12 * aliquotas[i][tributo] * trecho.ext12 * 10n ** 10n / extensaoTotal12);
      const { totalCents, parcelasCents } = ratearValorFiscal(parcelas);
      const campos = trechos.map((trecho, i) => ({
        aliquota: numero(aliquotas[i][tributo]),
        aliquotaEfetiva: numero(roundHalfEven(aliquotas[i][tributo] * trecho.ext12 / extensaoTotal12, CENTESIMO4) * CENTESIMO4),
        tributoCalculado: Number(parcelasCents[i]) / 100,
      }));
      return { campos, totalCents };
    };
    const [cbs, ibsEstadual, ibsMunicipal] = ['cbs', 'ibsEstadual', 'ibsMunicipal'].map(ratear);
    const saida = trechos.map((trecho, i) => ({
      numero: trecho.numero, municipio: trecho.municipio, uf: trecho.uf,
      baseCalculo: numero(base12), extensaoTrecho: numero(trecho.ext12),
      cbs: cbs.campos[i], ibsEstadual: ibsEstadual.campos[i], ibsMunicipal: ibsMunicipal.campos[i],
    }));
    const totaliza = tributo => {
      const valor = Number({ cbs: cbs.totalCents, ibsEstadual: ibsEstadual.totalCents, ibsMunicipal: ibsMunicipal.totalCents }[tributo]) / 100;
      return { baseCalculo: numero(base12), valorApurado: valor, valorDevido: valor, valorTributo: valor };
    };
    return {
      dataHoraEmissao: input.dataHoraEmissao,
      municipioOrigem: input.codigoMunicipioOrigem,
      ufMunicipioOrigem: input.ufMunicipioOrigem,
      cst: input.cst,
      cClassTrib: input.cClassTrib,
      baseCalculo: numero(base12),
      extensaoTotal: numero(extensaoTotal12),
      trechos: saida,
      total: { cbsTotal: totaliza('cbs'), ibsEstadualTotal: totaliza('ibsEstadual'), ibsMunicipalTotal: totaliza('ibsMunicipal') },
      warningDadosSimulados: dataFatoGerador >= LIMITE_DADOS_SIMULADOS ? 1 : null,
    };
  }
}
