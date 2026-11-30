/**
 * Expõe serviços fiscais por um contrato HTTP Fetch independente do provedor.
 * Mantém validação de transporte e respostas seguras fora do domínio.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ServiceFactory } from '../application/service-factory.js';
import { ValidationError, calculationKinds } from '../domain/base-calculo.js';
import { createOpenApi, documentationPage } from './openapi.js';

async function readJson(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ValidationError('Use Content-Type application/json.', [], 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ValidationError('Corpo JSON obrigatório.', [], 400, 'INVALID_JSON');
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) {
        await reader.cancel();
        throw new ValidationError('Corpo excede 64 KiB.', [], 413, 'PAYLOAD_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new ValidationError('JSON inválido.', [], 400, 'INVALID_JSON'); }
}

/**
 * Compõe a aplicação HTTP com colaboradores substituíveis.
 * Não inicia servidor nem mantém dados de usuário entre requisições.
 * @param {object} [options] Serviços de mercadorias, unificado e NFS-e, logger estruturado e adaptador opcional de assets.
 * @returns {{fetch: function(Request): Promise<Response>}} Aplicação Fetch portável.
 */
export function createApplication({ service = ServiceFactory.createBaseCalculo(), unifiedService = ServiceFactory.createBaseUnificada(), nfseService = ServiceFactory.createBaseNfse(), pedagioService = ServiceFactory.createPedagio(), nfseApoioService = ServiceFactory.createNfseApoio(), dadosAbertosService = ServiceFactory.createDadosAbertos(), logger = entry => console.log(JSON.stringify(entry)), assets } = {}) {
  const schema = createOpenApi(service, unifiedService, nfseService, pedagioService, nfseApoioService, dadosAbertosService);
  return {
    async fetch(request) {
      const requestId = crypto.randomUUID();
      const started = Date.now();
      const path = new URL(request.url).pathname;
      const log = (level, event, extra = {}) => logger({ timestamp: new Date().toISOString(), source: 'http/application:fetch', level, event, requestId, ...extra });
      const json = (body, status = 200) => Response.json(body, { status });
      log('info', 'request.started', { method: request.method });
      let response;
      try {
        const prefix = '/calculadora/base-calculo/';
        const kind = path.startsWith(prefix) ? path.slice(prefix.length) : '';
        const kinds = [...calculationKinds, 'base-calculo-unificada', 'base-calculo-unificada-nfse'];
        if (kinds.includes(kind)) {
          if (request.method !== 'POST') throw new ValidationError('Use POST neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const input = await readJson(request);
          const result = kind === 'base-calculo-unificada-nfse' ? nfseService.calculate(input) : kind === 'base-calculo-unificada' ? unifiedService.calculate(input) : service.calculate(kind, input);
          if (result.avisos?.length) log('warn', 'calculation.warnings', { kind, count: result.avisos.length });
          if (result.erros?.length) log('warn', 'calculation.business-errors', { kind, count: result.erros.length });
          const orientacao = result.erros?.length ? 'Revise os erros de negócio retornados antes de utilizar as bases; isto não é apuração final dos tributos.' : result.avisos?.length ? 'Revise os avisos de campos ignorados antes de utilizar as bases; isto não é apuração final dos tributos.' : 'Consulte as regras fiscais antes de utilizar a base; apuração de tributos ainda não portada.';
          response = json({ ...result, nest_step: orientacao });
        } else if (path === '/calculadora/pedagio') {
          if (request.method !== 'POST') throw new ValidationError('Use POST neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const result = pedagioService.calculate(await readJson(request));
          const { warningDadosSimulados, ...body } = result;
          const headers = warningDadosSimulados ? { 'x-warning-dados-simulados': String(warningDadosSimulados) } : undefined;
          response = json({ ...body, nest_step: 'Rateio informativo por trecho; consulte as regras fiscais e o catálogo de alíquotas vigentes antes de utilizar os valores.' });
          if (headers) for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
          if (warningDadosSimulados) log('warn', 'calculation.simulated-data', { kind: 'pedagio', warning: warningDadosSimulados });
        } else if (path.startsWith('/calculadora/nfse/')) {
          const url = new URL(request.url);
          const recurso = path.slice('/calculadora/nfse/'.length);
          if (recurso === 'base-calculo' || recurso === 'indicador-operacao/validate') {
            if (request.method !== 'POST') throw new ValidationError('Use POST neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
            const result = recurso === 'base-calculo' ? nfseApoioService.calcularBaseCalculo(await readJson(request)) : nfseApoioService.validarIndicadorOperacao(await readJson(request));
            response = json({ ...result, nest_step: 'Consulte as regras fiscais antes de utilizar o resultado; apuração de tributos ainda não portada.' });
          } else {
            if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
            const parametro = nome => url.searchParams.get(nome) ?? undefined;
            const operacoes = {
              'local-operacao': () => nfseApoioService.consultarLocalOperacao(parametro('cIndOp'), parametro('dataOcorrenciaFatoGerador')),
              'indicador-operacao': () => nfseApoioService.consultarIndicadoresOperacao(parametro('dataOcorrenciaFatoGerador'), parametro('nbs')),
              'locais-fornecimento': () => nfseApoioService.consultarLocaisFornecimento(parametro('codigo')),
              'locais-incidencia': () => nfseApoioService.consultarLocaisIncidencia(parametro('codigo')),
              'situacoes-classificacoes-tributarias': () => nfseApoioService.consultarSituacoesClassificacoesPorNbs(parametro('nbs'), parametro('data')),
            };
            const operacao = operacoes[recurso];
            if (!operacao) throw new ValidationError('Recurso não encontrado.', [], 404, 'NOT_FOUND');
            const result = operacao();
            response = json(Array.isArray(result) ? result : { ...result, nest_step: 'Consulte as regras fiscais antes de utilizar o resultado; apuração de tributos ainda não portada.' });
          }
        } else if (path.startsWith('/calculadora/dados-abertos/')) {
          if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const url = new URL(request.url);
          const parametro = nome => url.searchParams.get(nome) ?? undefined;
          const recurso = path.slice('/calculadora/dados-abertos/'.length);
          const CACHE_DADOS_ABERTOS = 'public, max-age=3600';
          const operacoes = {
            'ufs': { fn: () => dadosAbertosService.consultarUfs(), cache: true },
            'ufs/municipios': { fn: () => dadosAbertosService.consultarMunicipiosPorSiglaUf(parametro('siglaUf')), cache: true },
            'ncm': { fn: () => dadosAbertosService.consultarNcm(parametro('ncm'), parametro('data')) },
            'ncm/vigentes': { fn: () => dadosAbertosService.consultarNcmsVigentes(parametro('data')), cache: true },
            'nbs': { fn: () => dadosAbertosService.consultarNbs(parametro('nbs'), parametro('data')) },
            'nbs/lista': { fn: () => dadosAbertosService.listarNbs(parametro('data')) },
            'nbs-aplicaveis': { fn: () => dadosAbertosService.listarNbsAplicaveisPorClassificacao(parametro('cClassTrib'), parametro('data')) },
          };
          const operacao = operacoes[recurso];
          if (!operacao) throw new ValidationError('Recurso não encontrado.', [], 404, 'NOT_FOUND');
          const out = operacao.fn();
          const warningDadosSimulados = Array.isArray(out) ? undefined : out.warningDadosSimulados;
          const body = Array.isArray(out) ? out : (() => { const { warningDadosSimulados: _, ...rest } = out; return { ...rest, nest_step: 'Consulte as regras fiscais antes de utilizar o resultado; o catálogo reproduz o banco de homologação.' }; })();
          response = json(body);
          if (operacao.cache) response.headers.set('cache-control', CACHE_DADOS_ABERTOS);
          if (warningDadosSimulados) {
            response.headers.set('x-warning-dados-simulados', String(warningDadosSimulados));
            log('warn', 'calculation.simulated-data', { kind: 'dados-abertos', warning: warningDadosSimulados });
          }
        } else if (['/openapi.json', '/swagger', '/redoc', '/health'].includes(path)) {
          if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET ou HEAD.', [], 405, 'METHOD_NOT_ALLOWED');
          if (path === '/openapi.json') response = json(schema);
          else if (path === '/health') response = json({ status: 'ok', nest_step: 'Consulte /openapi.json para os cálculos disponíveis.' });
          else response = new Response(documentationPage(path === '/redoc'), { headers: { 'content-type': 'text/html; charset=utf-8' } });
        } else if (!path.startsWith('/calculadora') && !path.startsWith('/api') && assets && ['GET', 'HEAD'].includes(request.method)) {
          response = await assets.fetch(request);
        }
        if (!response || response.status === 404) throw new ValidationError('Recurso não encontrado.', [], 404, 'NOT_FOUND');
      } catch (error) {
        const safe = error instanceof ValidationError ? error : new ValidationError('Não foi possível processar a solicitação.', [], 500, 'INTERNAL_ERROR');
        log(safe.status >= 500 ? 'error' : 'warn', 'request.failed', { code: safe.code, status: safe.status });
        response = json({ error: { code: safe.code, message: safe.message, details: safe.details }, nest_step: safe.status >= 500 ? 'Tente novamente ou informe o identificador da solicitação ao suporte.' : 'Revise a entrada e consulte /openapi.json.' }, safe.status);
      }
      const headers = new Headers(response.headers);
      headers.set('x-request-id', requestId);
      headers.set('x-content-type-options', 'nosniff');
      headers.set('referrer-policy', 'no-referrer');
      if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
      if (response.status === 405) headers.set('allow', path.startsWith('/calculadora/') ? 'POST' : 'GET, HEAD');
      log('info', 'request.completed', { status: response.status, durationMs: Date.now() - started });
      return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
    },
  };
}
