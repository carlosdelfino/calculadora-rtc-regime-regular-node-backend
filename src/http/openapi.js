/**
 * Publica o contrato e as interfaces de consulta da API.
 * Deriva os campos das estratégias para evitar divergência com a validação.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { calculationKinds } from '../domain/base-calculo.js';

/**
 * Gera a especificação a partir dos metadados do serviço.
 * Mantém os DTOs publicados alinhados aos campos validados no domínio.
 * @param {import('../domain/base-calculo.js').BaseCalculoService} service Serviço da Factory.
 * @param {import('../domain/base-unificada.js').BaseUnificadaService} unifiedService Serviço unificado da Factory.
 * @param {import('../domain/base-unificada-nfse.js').BaseUnificadaNfseService} nfseService Serviço NFS-e da Factory.
 * @param {import('../domain/pedagio.js').PedagioService} pedagioService Serviço de pedágio da Factory.
 * @param {import('../domain/nfse-apoio.js').NfseApoioService} nfseApoioService Serviço de apoio NFS-e da Factory.
 * @param {import('../domain/classificacoes-tributarias.js').ClassificacoesTributariasService} classificacoesService Serviço de classificações da Factory.
 * @returns {object} Documento OpenAPI 3.1 serializável.
 */
export function createOpenApi(service, unifiedService, nfseService, pedagioService, nfseApoioService, classificacoesService) {
  const decimal = { oneOf: [{ type: 'string', pattern: '^\\d{1,18}(\\.\\d{1,12})?$', example: '105.00' }, { type: 'number', minimum: 0 }], description: 'Reais. Prefira string para preservar precisão; até 18 inteiros e 12 decimais. Omitido equivale a zero.' };
  const error = { type: 'object', required: ['error', 'nest_step'], properties: { error: { type: 'object', required: ['code', 'message', 'details'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' } } } } } }, nest_step: { type: 'string' } } };
  const json = schema => ({ 'application/json': { schema } });
  return {
    openapi: '3.1.0', info: { title: 'RTC — Bases de cálculo e apuração (migração parcial)', version: '0.19.0', description: 'Homologação. Port de CalculadoraService (apuração regime geral), BaseCalculoService, BaseCalculoUnificadaService, BaseCalculoUnificadaNfseService, PedagioService, NfseService (apoio) e DadosAbertosService (localidades, nomenclaturas, situações e classificações tributárias) Java. Acesso público: sem autenticação, nível de agente público, utilizável por humanos. Valores retornados como strings decimais exatas; contrato não é substituto integral do Java.' },
    paths: { ...Object.fromEntries(calculationKinds.map(kind => {
      const definition = service.describe(kind);
      return [`/calculadora/base-calculo/${kind}`, { post: {
        summary: `Base de cálculo: ${kind}`, security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Ano mínimo ${definition.inicio}. PIS/COFINS não podem ser informados a partir de 2027; ICMS/ISS a partir de 2033. Componentes não negativos e resultado não negativo.`,
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['anoFatoGerador'], properties: { anoFatoGerador: { type: 'integer', minimum: definition.inicio, maximum: 9999 }, ...Object.fromEntries(definition.campos.map(field => [field, decimal])) } }) },
        responses: { '200': { description: 'Base calculada sem arredondamento intermediário.', content: json({ type: 'object', required: ['baseCalculo', 'nest_step'], properties: { baseCalculo: { type: 'string', example: '105.00' }, nest_step: { type: 'string' } } }) }, ...Object.fromEntries([400, 404, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro; corrija conforme code, details e nest_step.', content: json(error) }])) },
      } }];
    })),
      '/calculadora/base-calculo/base-calculo-unificada': { post: {
        summary: 'Bases unificadas RG, IS e SN para NF-e/NFC-e', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: 'Port de BaseCalculoUnificadaService e ElementoBaseCalculo. Componentes flat não negativos; nulo/omitido equivale a zero. Campos inaplicáveis geram avisos por vigência, natureza ou modelo, nessa prioridade. Catálogo Java limitado a 2026–2033: fora dele as bases são zero e componentes não zero geram avisos. Bases negativas são permitidas. Publicação em duas casas HALF_EVEN, uma vez por base. Ordem dos avisos segue o catálogo no Node, não o Set Java.',
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['anoFatoGerador', 'tipoDocumento', 'natureza'], properties: {
          anoFatoGerador: { type: 'integer', minimum: 1, maximum: 9999 },
          tipoDocumento: { type: 'integer', enum: [55, 65] },
          natureza: { type: 'string', examples: ['BEM', 'SERVICO', 'serviço'], description: 'BEM ou SERVICO; aceita minúsculas e normalização de acentos.' },
          ...Object.fromEntries(unifiedService.describe().campos.map(field => [field, { anyOf: [decimal, { type: 'null' }] }])),
        } }), description: 'Mesmo domínio decimal dos endpoints anteriores; utilize strings para precisão integral.' },
        responses: {
          '200': { description: 'Bases publicadas e avisos; negativo não é erro de transporte neste endpoint.', content: json({ type: 'object', required: ['baseRG', 'baseIS', 'baseSN', 'avisos', 'nest_step'], properties: {
            ...Object.fromEntries(['baseRG', 'baseIS', 'baseSN'].map(field => [field, { type: 'string', pattern: '^-?\\d+\\.\\d{2}$', example: '850.00' }])),
            avisos: { type: 'array', items: { type: 'string' } }, nest_step: { type: 'string' },
          } }) },
          ...Object.fromEntries([400, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro de entrada ou transporte.', content: json(error) }])),
        },
      } },
      '/calculadora/base-calculo/base-calculo-unificada-nfse': { post: {
        summary: 'Bases unificadas RG e SN para NFS-e', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Port de BaseCalculoUnificadaNfseService Java. Situações: comum, salaoParceiro, locacao9903 (grupo locacao obrigatório). Documentos de ajuste usam tipos ${nfseService.describe().tiposAjuste.join(', ')}; tipo 199 exige xTpAjusteBC e tipo 9 só repercute no SN em salaoParceiro com regime 1 ou 2. Erros de negócio retornam em erros com HTTP 200; falhas estruturais usam 422. MEI retorna bases nulas. Publicação HALF_EVEN em duas casas.`,
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['anoFatoGerador', 'opSimpNac', 'situacao'], properties: {
          anoFatoGerador: { type: 'integer', minimum: 1, maximum: 9999 },
          opSimpNac: { anyOf: [{ type: 'integer', enum: [1, 2, 3, 4] }, { type: 'string', enum: ['1', '2', '3', '4'] }], description: '1=Não optante, 2=MEI, 3=Optante ME/EPP, 4=Optante pendente.' },
          situacao: { type: 'string', enum: ['comum', 'salaoParceiro', 'locacao9903'] },
          regApIBSCBSSN: { anyOf: [{ type: 'integer', enum: [1, 2, 3] }, { type: 'string', enum: ['1', '2', '3'] }, { type: 'null' }], description: 'Obrigatório para optantes (3,4); proibido para não optante. 1=IBS+CBS pelo SN, 2=CBS pelo SN + IBS regular, 3=Ambos regulares.' },
          ...Object.fromEntries(nfseService.describe().campos.map(field => [field, { anyOf: [{ oneOf: [{ type: 'string', pattern: '^-?\\d{1,18}(\\.\\d{1,12})?$' }, { type: 'number' }] }, { type: 'null' }], description: `${field}: Reais, com sinal permitido neste endpoint; nulo/omitido equivale a zero.` }])),
          documentos: { anyOf: [{ type: 'array', items: { type: 'object', additionalProperties: false, required: ['tpAjusteBC', 'vAjusteAplic'], properties: {
            tpAjusteBC: { type: 'string', enum: nfseService.describe().tiposAjuste, description: 'Código do ajuste; desconhecido é ignorado com aviso.' },
            vAjusteAplic: decimal,
            xTpAjusteBC: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Obrigatória para o tipo 199.' },
          } } }, { type: 'null' }] },
          locacao: { anyOf: [{ type: 'object', additionalProperties: false, required: ['pCopropriedade', 'vTotOper', 'vDescIncondTot', 'somaAjustesLocImoveis'], properties: {
            pCopropriedade: { ...decimal, description: 'Percentual de copropriedade (100 = locador único); acima de 100 permitido pelo Java.' },
            vTotOper: decimal, vDescIncondTot: decimal, somaAjustesLocImoveis: decimal,
          } }, { type: 'null' }], description: 'Obrigatório apenas quando situacao=locacao9903.' },
        } }) },
        responses: {
          '200': { description: 'Bases publicadas (ou nulas para MEI/sem SN), avisos e erros de negócio.', content: json({ type: 'object', required: ['baseRG', 'baseSN', 'avisos', 'erros', 'nest_step'], properties: {
            baseRG: { anyOf: [{ type: 'string', pattern: '^-?\\d+\\.\\d{2}$', example: '80.00' }, { type: 'null' }] },
            baseSN: { anyOf: [{ type: 'string', pattern: '^-?\\d+\\.\\d{2}$', example: '90.00' }, { type: 'null' }] },
            avisos: { type: 'array', items: { type: 'string' } },
            erros: { type: 'array', items: { type: 'object', required: ['codigo', 'mensagem'], properties: { codigo: { type: 'string', examples: ['EXXX-REGAP', 'E1534', 'LEIAUTE-XTP', 'EXXX-LOC-SN', 'E0436', 'BASE-NEGATIVA'] }, mensagem: { type: 'string' } } } },
            nest_step: { type: 'string' },
          } }) },
          ...Object.fromEntries([400, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro de entrada ou transporte.', content: json(error) }])),
        },
      } },
      '/calculadora/observabilidade/regime-geral': { post: {
        summary: 'Apuração em lote com isolamento de erros por item', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: 'Sem autenticação. Entrada igual a /calculadora/regime-geral. Validação estrutural equivalente ao Bean Validation Java acumula todas as violações por item (códigos VAL de CodigoValidacao); globais de validação (VAL) ou de negócio (ex.: REG-018/019) interrompem com 422 e a resposta traz errors[] no leiaute ErroDetalhe (type apontando o catálogo, title, code, pointer e detail); erros por item também carregam type. Erros de negócio por item retornam HTTP 200 com estadoItem INCONSISTENCIA_ENTRADA ou FALHA_TECNICA e erros contendo code, title, detail e pointer (índice original). Itens válidos retornam CALCULADO ou CALCULO_SIMULADO. Ordenação por nObj; total inclui apenas sucessos e é null sem sucessos. Erros de negócio usam códigos/títulos de ProblemType Java: REG-001 a REG-006, REG-008 a REG-013, REG-015/016, REG-018 a REG-021, REG-025 a REG-030, REG-032 a REG-038 e CAL-001/CAL-003/CAL-010; o pointer segue o campoDefault Java quando definido (ex.: #/itens/1/baseCalculo). Códigos restantes seguem incrementais; não há paridade integral nem acumulação de múltiplos erros de negócio por item.',
        requestBody: { required: true, content: json({ type: 'object', required: ['municipio', 'itens'], properties: { municipio: { type: 'integer' }, itens: { type: 'array', minItems: 1, items: { type: 'object' } } }, additionalProperties: true }) },
        responses: { '200': { description: 'Resultados individuais e total parcial; confira erros e nest_step.', content: json({ type: 'object', required: ['objetos', 'total', 'nest_step'], properties: { objetos: { type: 'array', items: { type: 'object' } }, total: { type: ['object', 'null'] }, nest_step: { type: 'string' } } }) }, ...Object.fromEntries([400, 404, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro global ou de transporte.', content: json(error) }])) },
      } },
      '/calculadora/regime-geral': { post: {
        summary: 'Apuração de CBS, IBS e Imposto Seletivo (leiaute ROC)', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: 'Port de CalculadoraService + ProcessamentoItemService + CalculoCbsIbsService + CalculoImpostoSeletivoService + MemoriaCalculoService do Java. Resolve classificação tributária, tratamento vigente e alíquotas publicadas do catálogo Flyway; avalia as expressões TRTR_* com decimais exatos (BigDecimal equivalente), sem eval. Regras: NCM e NBS são mutuamente exclusivos e o tipo de documento define a nomenclatura exigida (exceções 200038/515001); CST e cClassTrib devem existir e ser vinculados entre si e ao documento; o grupo impostoSeletivo é aceito apenas em NF-e/NFC-e; base de cálculo do item deve ser consistente com base + imposto informado do IS; a partir de 2027-01-01 alíquotas nominais de CBS/IBS UF/IBS município são obrigatórias para CSTs do grupo IBS/CBS (e antes disso proibidas), marcando o item como calculoSimulado; UF deriva do município quando omitida. Erros: 400 entrada estrutural, 404 recursos/catálogo não encontrados, 422 regras de negócio, 405 método errado.',
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['municipio', 'itens'], properties: {
          municipio: { type: 'integer', description: 'Código IBGE do município.', example: 2611606 },
          uf: { type: 'string', minLength: 2, maxLength: 2, example: 'PE', description: 'Sigla da UF; deriva do município quando omitida.' },
          tpDoc: { type: 'integer', example: 55, description: 'Tipo do documento fiscal (TPDF_TIPO): 55=NF-e, 65=NFC-e etc.' },
          dhFatoGerador: { type: 'string', example: '2026-01-15T10:00:00', description: 'Data/hora do fato gerador; na ausência usa dataHoraEmissao.' },
          dataHoraEmissao: { type: 'string', example: '2026-01-15T10:00:00' },
          gCompraGov: { type: 'object', properties: { tpEnteGov: { type: 'integer', enum: [1, 2, 3, 4, 5, 6] }, tpOperGov: { type: 'integer' } } },
          itens: { type: 'array', minItems: 1, items: { type: 'object', additionalProperties: false, required: ['numero', 'cst', 'cClassTrib'], properties: {
            numero: { type: 'integer' }, ncm: { type: 'string' }, nbs: { type: 'string' },
            cst: { type: 'string' }, cClassTrib: { type: 'string' },
            baseCalculo: decimal, quantidade: decimal, unidade: { type: 'string', example: 'UN' },
            impostoSeletivo: { type: 'object', properties: { cst: { type: 'string' }, cClassTrib: { type: 'string' }, baseCalculo: decimal, quantidade: decimal, unidade: { type: 'string' }, impostoInformado: decimal } },
            tributacaoRegular: { type: 'object', properties: { cst: { type: 'string' }, cClassTrib: { type: 'string' } } },
            aliquotasNominais: { type: 'object', properties: { cbs: { type: 'number' }, ibsEstadual: { type: 'number' }, ibsMunicipal: { type: 'number' }, impostoSeletivo: { type: 'object', properties: { adValorem: { type: 'number' }, adRem: { type: 'number' } } } }, description: 'Alíquotas em pontos percentuais; obrigatórias para CST do grupo IBS/CBS a partir de 2027.' },
            gComponentesBC: { type: 'object', description: 'Componentes da base unificada; soma valida a base informada.' },
          } } },
        } }) },
        responses: {
          '200': { description: 'Documento ROC: oper, objetos (nObj, tribCalc com IS e IBSCBS, calculoSimulado, memória de cálculo) e total.tribCalc agregado.', content: json({ type: 'object', required: ['oper', 'objetos', 'total', 'nest_step'], properties: {
            oper: { type: ['object', 'null'] },
            objetos: { type: 'array', items: { type: 'object' } },
            total: { type: 'object' }, nest_step: { type: 'string' },
          } }) },
          ...Object.fromEntries([400, 404, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro de entrada ou validação do pipeline Java.', content: json(error) }])),
        },
      } },
      '/calculadora/pedagio': { post: {
        summary: 'Rateio de CBS/IBS por trecho em operação de pedágio', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Port de PedagioService Java. Rateia CBS, IBS estadual e IBS municipal pelos trechos (${pedagioService.describe().catalogo}), com parcela truncada no centavo e maior resto fechando o total. Valida município/UF pelo catálogo IBGE do Flyway SQL: município inexistente ou fora da UF retorna 404; número duplicado, estrutura inválida ou extensão total zero retornam 422. Alíquota efetiva do trecho é informativa, em 4 casas. Datas fora da vigência do catálogo retornam 404; a partir de 2027-01-01 o Java sinalizaria x-warning-dados-simulados, mas o cálculo falha antes pela ausência de alíquota.`,
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['dataHoraEmissao', 'codigoMunicipioOrigem', 'ufMunicipioOrigem', 'cst', 'cClassTrib', 'baseCalculo', 'trechos'], properties: {
          dataHoraEmissao: { type: 'string', example: '2026-06-03T03:00:00-03:00', description: 'Data e hora de emissão com fuso; a data local seleciona a vigência das alíquotas.' },
          codigoMunicipioOrigem: { type: 'integer', minimum: 0, maximum: 9999999, example: 4314902 },
          ufMunicipioOrigem: { type: 'string', minLength: 2, maxLength: 2, example: 'RS' },
          cst: { type: 'string', minLength: 3, maxLength: 3, example: '000' },
          cClassTrib: { type: 'string', minLength: 6, maxLength: 6, example: '000002' },
          baseCalculo: { oneOf: [{ type: 'string', pattern: '^\\d{1,13}(\\.\\d{1,2})?$' }, { type: 'number', minimum: 0 }], description: 'Reais; tipo 13v2 do leiaute, até 2 casas.' },
          trechos: { type: 'array', minItems: 1, items: { type: 'object', additionalProperties: false, required: pedagioService.describe().trecho, properties: {
            numero: { type: 'integer', minimum: 1 }, municipio: { type: 'integer', minimum: 0, maximum: 9999999 }, uf: { type: 'string', minLength: 2, maxLength: 2 },
            extensao: { oneOf: [{ type: 'string', pattern: '^-?\\d{1,18}(\\.\\d{1,12})?$' }, { type: 'number' }], description: 'Extensão do trecho (km); a soma não pode ser zero.' },
          } } },
        } }) },
        responses: {
          '200': { description: 'Trechos rateados e totais; números em JSON, como no Java.', headers: { 'x-warning-dados-simulados': { description: 'Presente com valor 1 (CASO_GERAL) quando dados simulados se aplicam.', schema: { type: 'integer' } } }, content: json({ type: 'object', required: ['trechos', 'total', 'nest_step'], properties: {
            trechos: { type: 'array', items: { type: 'object' } },
            total: { type: 'object' }, nest_step: { type: 'string' },
          } }) },
          ...Object.fromEntries([400, 404, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro de entrada ou transporte.', content: json(error) }])),
        },
      } },
      '/calculadora/nfse/base-calculo': { post: {
        summary: 'Base de cálculo simples da NFS-e', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: 'Port de NfseService.calcularBaseCalculo. valorServico menos descontoIncondicional, vCalcReeRepRes, vCalcDedRedIBSCBS, ISS, PIS e COFINS. Ano mínimo 2026; PIS/COFINS não podem ser informados a partir de 2027 nem ISS a partir de 2033; base negativa é rejeitada. Componentes nulos/omitidos valem zero.',
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['anoFatoGerador', 'valorServico'], properties: {
          anoFatoGerador: { type: 'integer', minimum: 2026, maximum: 9999 },
          valorServico: decimal,
          ...Object.fromEntries(['descontoIncondicional', 'vCalcReeRepRes', 'vCalcDedRedIBSCBS', 'iss', 'pis', 'cofins'].map(field => [field, decimal])),
        } }) },
        responses: {
          '200': { description: 'Base calculada sem arredondamento intermediário.', content: json({ type: 'object', required: ['baseCalculo', 'nest_step'], properties: { baseCalculo: { type: 'number', example: 70.75 }, nest_step: { type: 'string' } } }) },
          ...Object.fromEntries([400, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro de entrada ou transporte.', content: json(error) }])),
        },
      } },
      '/calculadora/nfse/indicador-operacao/validate': { post: {
        summary: 'Valida combinação NBS + cClassTrib + cIndOp (+ cTribNac)', security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: 'Port da validação do IndicadorOperacaoRepository: a combinação existe quando há vínculo vigente em CLASSIF_NBS_INDOP_LC entre o NBS, a classificação e o indicador na data; cTribNac (4 ou 6 dígitos) é opcional e filtra o código de tributação nacional.',
        requestBody: { required: true, content: json({ type: 'object', additionalProperties: false, required: ['nbs', 'cClassTrib', 'cIndOp', 'dataOcorrenciaFatoGerador'], properties: {
          nbs: { type: 'string', pattern: '^\\d{9}$', example: '115021000' },
          cClassTrib: { type: 'string', pattern: '^\\d{6}$', example: '000001' },
          cIndOp: { type: 'string', pattern: '^\\d{6}$', example: '100301' },
          cTribNac: { type: 'string', pattern: '^\\d{4}$|^\\d{6}$', example: '0101' },
          dataOcorrenciaFatoGerador: { type: 'string', format: 'date', example: '2026-01-01' },
        } }) },
        responses: {
          '200': { description: 'Resultado da validação (valido booleano).', content: json({ type: 'object', required: ['valido', 'nest_step'], properties: { valido: { type: 'boolean' }, nest_step: { type: 'string' } } }) },
          ...Object.fromEntries([400, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro de entrada ou transporte.', content: json(error) }])),
        },
      } },
      ...Object.fromEntries([
        ['/calculadora/nfse/local-operacao', 'Local da operação pelo indicador', 'cIndOp e dataOcorrenciaFatoGerador; 404 quando o indicador não existe ou está fora de vigência.'],
        ['/calculadora/nfse/indicador-operacao', 'Indicadores de operação vigentes', 'dataOcorrenciaFatoGerador obrigatória; nbs (9 dígitos) opcional, com fallback para a lista geral quando o vínculo não existe; NBS inexistente retorna 404.'],
        ['/calculadora/nfse/locais-fornecimento', 'Locais de fornecimento (enum LocalFornecimento)', 'codigo opcional filtra um único valor; código inválido retorna 422.'],
        ['/calculadora/nfse/locais-incidencia', 'Locais de incidência (enum LocalIncidencia)', 'codigo opcional filtra um único valor; código inválido retorna 422.'],
        ['/calculadora/nfse/situacoes-classificacoes-tributarias', 'Situações e classificações por NBS', 'nbs (9 dígitos) e data obrigatórios; NBS inexistente retorna 404 e sem vínculo aplica o fallback 000001 do Java.'],
      ].map(([path, summary, detalhe]) => [path, { get: {
        summary, security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Consulta de apoio NFS-e portada do NfseService Java sobre o catálogo Flyway versionado. ${detalhe} Arrays preservam o contrato Java sem nest_step; objetos únicos o incluem.`,
        responses: {
          '200': { description: 'Resultado da consulta.', content: json({ anyOf: [{ type: 'array', items: { type: 'object' } }, { type: 'object' }] }) },
          ...Object.fromEntries([400, 404, 405, 422, 500].map(status => [status, { description: 'Erro seguro de entrada.', content: json(error) }])),
        },
      } }])),
      ...Object.fromEntries([
        ['/calculadora/dados-abertos/ufs', 'UFs do catálogo IBGE', 'Lista sigla, nome e código de todas as UFs; Cache-Control público de 1 hora, como no Java.'],
        ['/calculadora/dados-abertos/ufs/municipios', 'Municípios por UF', 'siglaUf obrigatória; UF desconhecida retorna lista vazia; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/ncm', 'Consulta NCM com hierarquia e alíquotas IS', 'ncm (somente dígitos) e data obrigatórios; NCM inexistente na data retorna 404; sinaliza tributadoPeloImpostoSeletivo pelas alíquotas ad valorem/ad rem vigentes e emite x-warning-dados-simulados quando tributado a partir de 2027-01-01.'],
        ['/calculadora/dados-abertos/ncm/vigentes', 'NCMs completos vigentes', 'data obrigatória; somente códigos de 8 dígitos vigentes, ordenados; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/nbs', 'Consulta NBS com hierarquia e alíquota IS', 'nbs (somente dígitos) e data obrigatórios; NBS inexistente na data retorna 404; mesma política de warning do NCM.'],
        ['/calculadora/dados-abertos/nbs/lista', 'NBS completas vigentes', 'data obrigatória; somente códigos de 9 dígitos vigentes, ordenados.'],
        ['/calculadora/dados-abertos/nbs-aplicaveis', 'NBS aplicáveis por cClassTrib', 'cClassTrib e data obrigatórios; classificação inexistente para CBS/IBS retorna 404; nomenclatura sem NBS retorna vazio; sem vínculo registrado retorna todas as NBS; com vínculos, exclui exceções vigentes.'],
        ['/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/por-atores', 'Classificações CBS/IBS por atores', 'data obrigatória; fornecedor e adquirente (ids numéricos) e siglaDfe opcionais compõem E lógico; classificação sem vínculo vigente no papel admite qualquer ator; sigla desconhecida resulta em lista vazia; id não numérico retorna 400.'],
        ['/calculadora/dados-abertos/classificacoes-tributarias/nbs', 'Classificações aplicáveis a uma NBS', 'nbs e data obrigatórios; NBS inexistente retorna 404; concatena vínculos vigentes sem exceção com classificações de serviço sem vínculo.'],
        ['/calculadora/dados-abertos/classificacoes-tributarias/nbs-aplicavel', 'Validador NBS aplicável', 'cClassTrib, nbs (9 dígitos) e dataOcorrenciaFatoGerador obrigatórios; classificação inexistente retorna 404; vínculo ausente/excepcionado retorna valido=false; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/classificacoes-tributarias/ncm-aplicavel', 'Validador NCM aplicável', 'cClassTrib, ncm (8 dígitos) e dataOcorrenciaFatoGerador obrigatórios; mesma tabela-verdade do validador NBS; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/fundamentacoes-legais', 'Fundamentações legais vigentes', 'data obrigatória; vínculos FUNDAMENTACAO_CLASSIFICACAO vigentes ordenados por cClassTrib, excluindo as do Imposto Seletivo, como no Java.'],
        ['/calculadora/dados-abertos/aliquota-uniao', 'Alíquota de referência CBS (União)', 'data obrigatória; sem referência vigente retorna 404; emite x-warning-dados-simulados a partir de 2027-01-01.'],
        ['/calculadora/dados-abertos/aliquota-uf', 'Alíquota de referência IBS estadual', 'codigoUf e data obrigatórios; mesmo contrato da aliquota-uniao.'],
        ['/calculadora/dados-abertos/aliquota-municipio', 'Alíquota de referência IBS municipal', 'codigoMunicipio e data obrigatórios; mesmo contrato da aliquota-uniao.'],
        ['/calculadora/dados-abertos/dfe/grupos', 'Tipos de DF-e agrupados', 'data opcional (ausente usa a data atual, como no Java); grupos sem tipos vigentes são omitidos; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/ator/grupos', 'Atores agrupados por grupo', 'data obrigatória; papel opcional FORNECEDOR/ADQUIRENTE filtra por vínculo vigente em ATOR_CLASSIFICACAO; papel fora do enum retorna 400; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/nomenclatura/{siglaDfe}/{cClassTrib}', 'Nomenclatura exigida por DF-e e classificação', 'Classificação inexistente retorna 404 antes de sigla inválida (422); retorna SEM, NCM, NBS, MISTO ou as exceções do Anexo IX; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/redutores-compra-governamental', 'Redutores de compra governamental', 'Todas as vigências cadastradas, por início; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/transferencias-cbs', 'Cronograma de transferências CBS', 'Todas as vigências cadastradas, por início; cache público de 1 hora.'],
        ['/calculadora/dados-abertos/transferencias-ibs', 'Cronograma de transferências IBS', 'Dois registros fixos do DadosAbertosService Java (0% em 2026, 100% a partir de 2027); cache público de 1 hora.'],
        ['/calculadora/dados-abertos/versao', 'Versão da aplicação e da base', 'Última linha de VERSAO_BASE_DADO (versaoDb, descricaoVersaoDb, dataVersaoDb) mais versaoApp e ambiente.'],
      ].map(([path, summary, detalhe]) => [path, { get: {
        summary, security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Consulta de dados abertos portada do DadosAbertosService Java sobre o catálogo Flyway versionado. ${detalhe} Arrays preservam o contrato Java sem nest_step; objetos únicos o incluem.`,
        responses: {
          '200': { description: 'Resultado da consulta.', content: json({ anyOf: [{ type: 'array', items: { type: 'object' } }, { type: 'object' }] }) },
          ...Object.fromEntries([400, 404, 405, 422, 500].map(status => [status, { description: 'Erro seguro de entrada.', content: json(error) }])),
        },
      } }])),
      ...Object.fromEntries([
        ['/calculadora/observabilidade/erros', 'Descrição de um código de erro catalogado', 'codigo obrigatório; resolve REG/CAL de ProblemType e depois VAL de CodigoValidacao, como o ErroService Java; desconhecido retorna 404.', { name: 'codigo', in: 'query', required: true, schema: { type: 'string', example: 'REG-005' }, description: 'Código do catálogo (REG-###, CAL-### ou VAL-###).' }, { type: 'object', properties: { codigo: { type: 'string' }, titulo: { type: 'string' }, descricao: { type: 'string' }, nest_step: { type: 'string' } } }],
        ['/calculadora/download/url', 'URL de download por plataforma', 'platform obrigatório (case-insensitive, trim); desconhecida retorna 404 com a lista de disponíveis; plataforma sem URL configurada retorna 204, como o DownloadService Java sobre application.download.platforms (RTC_DOWNLOAD_PLATFORMS); oculto (@Hidden) no OpenAPI Java.', { name: 'platform', in: 'query', required: true, schema: { type: 'string', example: 'windows' }, description: 'Nome da plataforma configurada.' }, { type: 'object', properties: { downloadUrl: { type: 'string', format: 'uri' }, nest_step: { type: 'string' } }, extraResponses: { '204': { description: 'Plataforma existe, mas sem URL configurada.' } } }],
        ['/calculadora/xml/generate', 'Tipos de documento XML geráveis', 'Listagem portada de TipoDocumento.getDocumentosGeracao (XMLController Java): nome, mnemonico e versaoNotaTecnica (TipoDocumentoDTO). POST gera o grupo tributário XML dos sete tipos a partir do ROC.', null, { type: 'object', properties: { tipos: { type: 'array', items: { type: 'object', properties: { nome: { type: 'string' }, mnemonico: { type: 'string' }, versaoNotaTecnica: { type: 'string' } } } }, nest_step: { type: 'string' } } }],
        ['/calculadora/xml/validate', 'Tipos de documento XML validáveis', 'Listagem portada de TipoDocumento.getDocumentosValidacao (XMLController Java): inclui nfse, exclusiva da validação. POST valida o XML contra o XSD grupo ou nota.', null, { type: 'object', properties: { tipos: { type: 'array', items: { type: 'object', properties: { nome: { type: 'string' }, mnemonico: { type: 'string' }, versaoNotaTecnica: { type: 'string' } } } }, nest_step: { type: 'string' } } }],
        ['/versao/status', 'Comparativo de versões local × online', 'Modo offline do Java (VersaoOfflineController): compara versaoApp (por semver), versaoDb e dataVersaoDb locais com o /dados-abertos/versao remoto configurado por RTC_VERSAO_URL; falha remota devolve campos remotos nulos e indicadores falsos, sem propagar o erro.', null, { type: 'object', properties: { aplicacaoAtualizada: { type: 'boolean' }, dbAtualizada: { type: 'boolean' }, dataDbAtualizada: { type: 'boolean' }, versaoAplicacaoLocal: { type: 'string' }, versaoAplicacaoRemota: { type: 'string' }, versaoDbLocal: { type: 'string' }, versaoDbRemota: { type: 'string' }, dataDbLocal: { type: 'string' }, dataDbRemota: { type: 'string' }, nest_step: { type: 'string' } } }],
      ].map(([path, summary, detalhe, parametro, schema]) => [path, {
        ...(path === '/calculadora/xml/generate' ? { post: xmlGeracaoPost(json, error) } : path === '/calculadora/xml/validate' ? { post: xmlValidacaoPost(json, error) } : {}), get: {
        summary, security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Serviço operacional portado do projeto Java (ErroService, DownloadService, VersaoOfflineService). ${detalhe}`,
        ...(parametro ? { parameters: [parametro] } : {}),
        responses: {
          '200': { description: 'Resultado da consulta.', content: json(schema) },
          ...Object.fromEntries([400, 404, 405, 422, 500].map(status => [status, { description: 'Erro seguro de entrada.', content: json(error) }])),
          ...(schema.extraResponses ?? {}),
        },
      } }])),
      ...classificacoesPaths(classificacoesService, json, error),
    },
  };
}

/**
 * Documenta a validação XSD dos oito documentos do XmlService Java.
 * @param {function(object): object} json Envelope application/json.
 * @param {object} error Esquema de erro seguro.
 * @returns {object} Operação OpenAPI do POST /calculadora/xml/validate.
 */
function xmlValidacaoPost(json, error) {
  return {
    summary: 'Valida um XML fiscal contra o XSD grupo ou nota do documento',
    security: [], 'x-agent-level': 'public', 'x-human-usable': true,
    description: 'Port de XmlService.validarXml: valida contra grupo.xsd (grupo tributário, como o gerado por /calculadora/xml/generate) ou nota.xsd (documento completo) dos schemas oficiais empacotados no Java, compilados em src/data/xsd por scripts/gerar-esquemas-xsd.mjs. Parser e validador em JavaScript puro (sem DTD, entidades externas ou acesso a rede, como o parser endurecido do Java), portáveis para edge. Suporta sequence, choice, any (strict/lax/skip), extensões, whiteSpace, enumeration, pattern, length/minLength/maxLength, minInclusive, ID e unique. Retorna a primeira violação no formato do Java ("Erro na validação do XML: Erro na linha L, coluna C: cvc-...") com textos próprios em português que não repetem valores do documento; não verifica assinatura nem regras de negócio da SEFAZ. Diferença do Java: resposta JSON {valido, tipo, subtipo, nest_step} em vez do literal true. Limite de corpo: 1 MiB.',
    parameters: [
      { name: 'tipo', in: 'query', required: true, schema: { type: 'string', enum: ['nfe', 'nfce', 'nfse', 'cte', 'cte-simplificado', 'bpe', 'bpe-tm', 'nf3e'] }, description: 'Mnemonico do TipoDocumento, sem diferenciar maiúsculas. Desconhecido: 400 INVALID_PARAMETER.' },
      { name: 'subtipo', in: 'query', required: true, schema: { type: 'string', enum: ['grupo', 'nota'] }, description: 'TipoXml: grupo (grupo tributário) ou nota (documento completo). Desconhecido: 400 INVALID_PARAMETER.' },
    ],
    requestBody: { required: true, content: { 'application/xml': { schema: { type: 'string' } }, 'text/xml': { schema: { type: 'string' } } } },
    responses: {
      '200': { description: 'XML válido contra o schema.', content: json({ type: 'object', required: ['valido', 'tipo', 'subtipo', 'nest_step'], properties: { valido: { const: true }, tipo: { type: 'string' }, subtipo: { type: 'string' }, nest_step: { type: 'string' } } }) },
      '422': { description: 'XML_INVALIDO: details [{field: "xml", linha, coluna, regra}] com a regra cvc-* ou xml-bem-formado.', content: json(error) },
      ...Object.fromEntries([400, 405, 413, 415, 500].map(status => [status, { description: 'Erro seguro com code, message, details e nest_step.', content: json(error) }])),
    },
  };
}

/**
 * Documenta a geração XML dos sete documentos do XmlService Java.
 * Mantém o contrato do POST junto ao GET de catálogo, no mesmo caminho.
 * @param {function(object): object} json Envelope application/json.
 * @param {object} error Esquema de erro seguro.
 * @returns {object} Operação OpenAPI do POST /calculadora/xml/generate.
 */
function xmlGeracaoPost(json, error) {
  const roc = { type: 'object', required: ['objetos'], description: 'ROC como o retornado por POST /calculadora/regime-geral (oper, objetos, total). Campos fora do modelo XML, como memoriaCalculo, são ignorados.', properties: {
    oper: { type: 'object', properties: { gCompraGov: { type: 'object', properties: {
      tpEnteGov: { type: 'integer', minimum: 1, maximum: 6 }, pRedutor: { type: ['string', 'number'], description: 'Percentual de 0 a 100; saída com HALF_EVEN e 2 a 4 casas.' }, tpOperGov: { type: 'integer', minimum: 1, maximum: 5 },
    } } } },
    objetos: { type: 'array', minItems: 1, items: { type: 'object', required: ['tribCalc'], properties: {
      nObj: { type: 'integer', description: 'Vira o atributo nItem (NF-e, NFC-e, NF3e) ou nViagem (BPe TM).' },
      tribCalc: { type: 'object', required: ['IBSCBS'], properties: { IS: { type: 'object' }, IBSCBS: { type: 'object', required: ['CST', 'cClassTrib'] } } },
    } } },
    total: { type: 'object', description: 'Obrigatório em nfe, nfce, bpe-tm e nf3e.', properties: { tribCalc: { type: 'object' } } },
  } };
  return {
    summary: 'Gera o grupo tributário XML de um documento fiscal a partir do ROC',
    security: [], 'x-agent-level': 'public', 'x-human-usable': true,
    description: 'Port de XmlService.gerarXml e dos serializadores NfeXmlService, NfceXmlService, CteXmlService, CteSimplificadoXmlService, BpeXmlService, BpeTMXmlService e Nf3eXmlService. Elementos, ordem, atributos e namespaces vêm das classes JAXB (data/xml-esquemas.js) e a saída reproduz o recuo de 2 espaços dos XMLs de referência do Java. cte, cte-simplificado, bpe e bpe-tm exigem exatamente um item; nfe, nfce, bpe-tm e nf3e exigem total. Textos são preservados; números JSON são formatados pelos serializers do ROC Java (v*: 2 casas; p*, adRem*, qBCMono*: 2 a 4; qTrib: inteiro ou 4), reproduzindo o XML que o Java geraria do mesmo ROC. Não recalcula tributos, não assina e não valida XSD. Resposta JSON {tipo, xml, nest_step} por padrão; com Accept: application/xml retorna o XML bruto, como o Java, e a orientação no cabeçalho x-nest-step (URL-encoded). Limite de corpo: 64 KiB.',
    parameters: [
      { name: 'tipo', in: 'query', required: true, schema: { type: 'string', enum: ['nfe', 'nfce', 'cte', 'cte-simplificado', 'bpe', 'bpe-tm', 'nf3e'] }, description: 'Mnemonico do TipoDocumento, sem diferenciar maiúsculas; nfse não tem geração no Java. Ausente ou desconhecido: 422 XML_TYPE_NOT_SUPPORTED.' },
      { name: 'accept', in: 'header', required: false, schema: { type: 'string', enum: ['application/json', 'application/xml'] }, description: 'application/xml retorna o XML bruto do Java.' },
    ],
    requestBody: { required: true, content: json(roc) },
    responses: {
      '200': { description: 'Grupo tributário XML, sem assinatura nem documento completo.', headers: { 'x-nest-step': { description: 'Orientação URL-encoded quando Accept: application/xml.', schema: { type: 'string' } } }, content: { ...json({ type: 'object', required: ['tipo', 'xml', 'nest_step'], properties: { tipo: { type: 'string' }, xml: { type: 'string' }, nest_step: { type: 'string' } } }), 'application/xml': { schema: { type: 'string' } } } },
      ...Object.fromEntries([400, 405, 413, 415, 422, 500].map(status => [status, { description: 'Erro seguro com code, message, details e nest_step. ROC inválido: INVALID_ROC.', content: json(error) }])),
    },
  };
}

/**
 * Documenta as consultas de situações e classificações tributárias.
 * Mantém os parâmetros de caminho, cache e avisos alinhados ao resolvedor de rotas.
 * @param {import('../domain/classificacoes-tributarias.js').ClassificacoesTributariasService} classificacoesService Serviço da Factory.
 * @param {function(object): object} json Envelope application/json.
 * @param {object} error Esquema de erro seguro.
 * @returns {object} Paths OpenAPI das operações.
 */
function classificacoesPaths(classificacoesService, json, error) {
  const { siglasDfe, dfeImpostoSeletivo } = classificacoesService.describe();
  const data = { name: 'data', in: 'query', required: true, schema: { type: 'string', format: 'date', example: '2027-01-01' }, description: 'Data de referência das vigências (AAAA-MM-DD).' };
  const sigla = { name: 'siglaDfe', in: 'query', required: false, schema: { type: 'string', example: 'NF-e' }, description: `Sigla em qualquer formato, normalizada sem espaços, hífens e sublinhados; deve coincidir com ${siglasDfe.join(', ')}. Desconhecida retorna 422 SIGLA_DFE_NAO_ENCONTRADA.` };
  const caminho = (name, example, description) => ({ name, in: 'path', required: true, schema: { type: 'string', example }, description });
  const cClassTrib = caminho('cClassTrib', '000001', 'Código da classificação tributária.');
  const cst = caminho('cst', '000', 'Código da situação tributária; CST desconhecido retorna lista vazia.');
  const classificacao = { type: 'object', description: 'ClassificacaoTributariaDadosAbertosOutput; nulos omitidos e booleanos sempre presentes, como no Jackson.', properties: {
    codigo: { type: 'string' }, descricao: { type: 'string' }, tipoAliquota: { type: 'string' }, nomenclatura: { type: 'string' }, descricaoTratamentoTributario: { type: 'string' },
    ...Object.fromEntries(['incompativelComSuspensao', 'exigeGrupoDesoneracao', 'possuiPercentualReducao', 'indicaApropriacaoCreditoAdquirenteCbs', 'indicaApropriacaoCreditoAdquirenteIbs', 'indicaCreditoPresumidoFornecedor', 'indicaCreditoPresumidoAdquirente'].map(f => [f, { type: 'boolean' }])),
    creditoOperacaoAntecedente: { type: 'string' }, percentualReducaoCbs: { type: 'number' }, percentualReducaoIbsUf: { type: 'number' }, percentualReducaoIbsMun: { type: 'number' },
    tipoReceitaBrutaSimplesNacional: { type: 'integer', description: 'Somente na consulta CBS/IBS por código.' },
    tiposDfeClassificacao: { type: 'array', items: { type: 'object', properties: { tipo: { type: 'integer' }, sigla: { type: 'string' }, descricao: { type: 'string' } } } },
    dataAtualizacao: { type: 'string', format: 'date' },
  } };
  const aninhado = { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, codigo: { type: 'string' }, descricao: { type: 'string' }, classificacoesTributarias: { type: 'array', items: { type: 'object', properties: { codigo: { type: 'string' }, descricao: { type: 'string' } } } } } } };
  const cache = { 'cache-control': { description: 'public, max-age=3600, como no Java.', schema: { type: 'string' } } };
  const operacoes = [
    ['/calculadora/dados-abertos/situacoes-tributarias/cbs-ibs', 'CSTs CBS/IBS com classificações', 'Sem siglaDfe, a vigência considerada é apenas a do vínculo tributo/CST (a da classificação não é filtrada, como no Java); com siglaDfe, apenas classificações com vínculo de DF-e vigente.', [sigla, data], aninhado, cache],
    ['/calculadora/dados-abertos/situacoes-tributarias/is', 'CSTs do Imposto Seletivo com classificações', `siglaDfe fora de ${dfeImpostoSeletivo.join('/')} retorna lista vazia.`, [sigla, data], aninhado, cache],
    ['/calculadora/dados-abertos/situacoes-tributarias/imposto-seletivo', 'Situações tributárias do Imposto Seletivo', 'Lista {id, codigo, descricao} com vínculo IS vigente.', [data], { type: 'array', items: { type: 'object' } }],
    ['/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs', 'Classificações CBS/IBS vigentes', 'Inclui créditos, crédito da operação antecedente e percentuais de redução por tributo, ordenadas por código.', [data], { type: 'array', items: classificacao }],
    ['/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/class-trib/{cClassTrib}', 'Classificação CBS/IBS por código', 'Acrescenta tipoReceitaBrutaSimplesNacional; inexistente na data retorna 404 CLASSIFICACAO_NAO_ENCONTRADA.', [cClassTrib, data], classificacao],
    ['/calculadora/dados-abertos/classificacoes-tributarias/imposto-seletivo', 'Classificações do Imposto Seletivo vigentes', 'Emite x-warning-dados-simulados=1 a partir de 2027-01-01. dataAtualizacao é omitida, como no Java (o índice lido é um indicador inteiro).', [data], { type: 'array', items: classificacao }, { 'x-warning-dados-simulados': { description: '1 (CASO_GERAL) a partir de 2027-01-01.', schema: { type: 'integer' } } }],
    ['/calculadora/dados-abertos/classificacoes-tributarias/is/class-trib/{cClassTrib}', 'Classificação do Imposto Seletivo por código', 'Inexistente na data retorna 404 CLASSIFICACAO_NAO_ENCONTRADA.', [cClassTrib, data], classificacao],
    ['/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/{cst}', 'Classificações CBS/IBS por CST', 'Exige vínculo vigente do CST com CBS, IBSUF ou IBSMun.', [cst, data], { type: 'array', items: classificacao }],
    ['/calculadora/dados-abertos/classificacoes-tributarias/imposto-seletivo/{cst}', 'Classificações do IS por CST', 'Exige vínculo vigente do CST com o IS.', [cst, data], { type: 'array', items: classificacao }],
    ['/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/{siglaDfe}/{cClassTrib}', 'Validade da classificação para um DF-e', 'Classificação inexistente retorna 404 antes da validação da sigla (422), como no Java. Retorna validoParaSiglaDfeInformado e os grupos exigidos no documento.', [caminho('siglaDfe', 'NFSe', 'Sigla do DF-e em qualquer formato.'), cClassTrib, data], { type: 'object', properties: { siglaDfeInformado: { type: 'string' }, validoParaSiglaDfeInformado: { type: 'boolean' }, nomenclatura: { type: 'string' }, exigeGrupoTributacaoRegular: { type: 'boolean' }, permiteDiferimento: { type: 'boolean' }, possibilidadeCreditoPresumido: { type: 'boolean' }, exigeGrupoIbsCbs: { type: 'boolean' }, nest_step: { type: 'string' } } }],
    ['/calculadora/dados-abertos/classificacoes-tributarias/{idSituacaoTributaria}', 'Classificações por ID de situação (legado)', 'Descontinuado no Java desde 2026-01-13; prefira os endpoints cbs-ibs e imposto-seletivo. ID não numérico retorna 422.', [caminho('idSituacaoTributaria', '1', 'ID numérico da situação tributária.'), data], { type: 'array', items: classificacao }, undefined, true],
  ];
  return Object.fromEntries(operacoes.map(([path, summary, detalhe, parameters, schema, headers, deprecated]) => [path, { get: {
    summary, security: [], 'x-agent-level': 'public', 'x-human-usable': true, ...(deprecated ? { deprecated: true } : {}),
    description: `Port de DadosAbertosService (situações e classificações tributárias) sobre o catálogo Flyway versionado. ${detalhe} Arrays preservam o contrato Java sem nest_step; objetos únicos o incluem.`,
    parameters,
    responses: {
      '200': { description: 'Resultado da consulta.', ...(headers ? { headers } : {}), content: json(schema) },
      ...Object.fromEntries([400, 404, 405, 422, 500].map(status => [status, { description: 'Erro seguro de entrada.', content: json(error) }])),
    },
  } }]));
}

/**
 * Produz o HTML de consulta do contrato público.
 * Usa versões fixas de componentes visuais; o contrato continua servido localmente.
 * @param {boolean} [redoc=false] Seleciona ReDoc em vez de Swagger UI.
 * @returns {string} Página HTML sem dados de usuário.
 */
export function documentationPage(redoc = false) {
  const content = redoc
    ? '<redoc spec-url="/openapi.json"></redoc><script src="https://cdn.jsdelivr.net/npm/redoc@2.5.0/bundles/redoc.standalone.js"></script>'
    : '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.27.1/swagger-ui.css"><div id="swagger-ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.27.1/swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:"/openapi.json",dom_id:"#swagger-ui"})</script>';
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RTC — API</title><body>${content}</body></html>`;
}
