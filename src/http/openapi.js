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
 * @returns {object} Documento OpenAPI 3.1 serializável.
 */
export function createOpenApi(service, unifiedService, nfseService, pedagioService, nfseApoioService, dadosAbertosService) {
  const decimal = { oneOf: [{ type: 'string', pattern: '^\\d{1,18}(\\.\\d{1,12})?$', example: '105.00' }, { type: 'number', minimum: 0 }], description: 'Reais. Prefira string para preservar precisão; até 18 inteiros e 12 decimais. Omitido equivale a zero.' };
  const error = { type: 'object', required: ['error', 'nest_step'], properties: { error: { type: 'object', required: ['code', 'message', 'details'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' } } } } } }, nest_step: { type: 'string' } } };
  const json = schema => ({ 'application/json': { schema } });
  return {
    openapi: '3.1.0', info: { title: 'RTC — Bases de cálculo (migração parcial)', version: '0.6.0', description: 'Homologação. Port de BaseCalculoService, BaseCalculoUnificadaService, BaseCalculoUnificadaNfseService, PedagioService e NfseService (apoio) Java, não calcula tributos finais. Acesso público: sem autenticação, nível de agente público, utilizável por humanos. Valores retornados como strings decimais exatas; contrato não é substituto integral do Java.' },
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
      ].map(([path, summary, detalhe]) => [path, { get: {
        summary, security: [], 'x-agent-level': 'public', 'x-human-usable': true,
        description: `Consulta de dados abertos portada do DadosAbertosService Java sobre o catálogo Flyway versionado. ${detalhe} Arrays preservam o contrato Java sem nest_step; objetos únicos o incluem.`,
        responses: {
          '200': { description: 'Resultado da consulta.', content: json({ anyOf: [{ type: 'array', items: { type: 'object' } }, { type: 'object' }] }) },
          ...Object.fromEntries([400, 404, 405, 422, 500].map(status => [status, { description: 'Erro seguro de entrada.', content: json(error) }])),
        },
      } }])),
    },
  };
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
