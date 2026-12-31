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
import { criarRotasDadosAbertos, CACHE_DADOS_ABERTOS } from './dados-abertos-rotas.js';

/**
 * Lê o corpo com limite de bytes e decodificação UTF-8 estrita, sem bufferizar além do limite.
 * @param {Request} request Requisição Fetch.
 * @param {number} limite Máximo de bytes aceitos.
 * @param {string} rotulo Nome do formato para a mensagem de erro.
 * @returns {Promise<string>} Texto decodificado.
 * @throws {ValidationError} 400 sem corpo ou UTF-8 inválido; 413 acima do limite.
 */
async function readText(request, limite, rotulo) {
  const reader = request.body?.getReader();
  if (!reader) throw new ValidationError(`Corpo ${rotulo} obrigatório.`, [], 400, rotulo === 'JSON' ? 'INVALID_JSON' : 'INVALID_XML');
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limite) {
        await reader.cancel();
        throw new ValidationError(`Corpo excede ${limite / 1024} KiB.`, [], 413, 'PAYLOAD_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new ValidationError(`${rotulo} inválido: UTF-8 malformado.`, [], 400, rotulo === 'JSON' ? 'INVALID_JSON' : 'INVALID_XML'); }
}

const mediaType = request => request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();

async function readJson(request) {
  if (mediaType(request) !== 'application/json') {
    throw new ValidationError('Use Content-Type application/json.', [], 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  const texto = await readText(request, 65536, 'JSON');
  try { return JSON.parse(texto); }
  catch { throw new ValidationError('JSON inválido.', [], 400, 'INVALID_JSON'); }
}

/** Limite de XML: as notas de referência do Java têm até 12 KiB; 1 MiB cobre NF-e com 990 itens. */
const LIMITE_XML = 1024 * 1024;

async function readXml(request) {
  if (!['application/xml', 'text/xml'].includes(mediaType(request))) {
    throw new ValidationError('Use Content-Type application/xml.', [], 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  return readText(request, LIMITE_XML, 'XML');
}

/**
 * Compõe a aplicação HTTP com colaboradores substituíveis.
 * Não inicia servidor nem mantém dados de usuário entre requisições.
 * @param {object} [options] Serviços de mercadorias, unificado e NFS-e, logger estruturado e adaptador opcional de assets.
 * @returns {{fetch: function(Request): Promise<Response>}} Aplicação Fetch portável.
 */
export function createApplication({ service = ServiceFactory.createBaseCalculo(), unifiedService = ServiceFactory.createBaseUnificada(), nfseService = ServiceFactory.createBaseNfse(), pedagioService = ServiceFactory.createPedagio(), nfseApoioService = ServiceFactory.createNfseApoio(), dadosAbertosService = ServiceFactory.createDadosAbertos(), classificacoesService = ServiceFactory.createClassificacoesTributarias(), auxiliaresService = ServiceFactory.createDadosAbertosAuxiliares(), erroService = ServiceFactory.createErro(), downloadService = ServiceFactory.createDownload(), versaoOfflineService = ServiceFactory.createVersaoOffline(), tiposXmlService = ServiceFactory.createTiposXml(), xmlGeracaoService = ServiceFactory.createXmlGeracao(), xmlValidacaoService = ServiceFactory.createXmlValidacao(), calculoTributosService = ServiceFactory.createCalculoTributos(), logger = entry => console.log(JSON.stringify(entry)), assets } = {}) {
  const schema = createOpenApi(service, unifiedService, nfseService, pedagioService, nfseApoioService, classificacoesService);
  const resolverDadosAbertos = criarRotasDadosAbertos({ dadosAbertosService, classificacoesService, auxiliaresService });
  return {
    async fetch(request) {
      const requestId = crypto.randomUUID();
      const started = Date.now();
      const path = new URL(request.url).pathname;
      const log = (level, event, extra = {}) => logger({ timestamp: new Date().toISOString(), source: 'http/application:fetch', level, event, requestId, ...extra });
      const json = (body, status = 200) => Response.json(body, { status });
      const tipoErro = (code, url) => `${new URL(url).origin}/calculadora/observabilidade/erros?codigo=${encodeURIComponent(code)}`;
      const comTipoErro = (detalhe, url) => ({ type: tipoErro(detalhe.code, url), ...detalhe });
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
        } else if (['/calculadora/regime-geral', '/calculadora/observabilidade/regime-geral'].includes(path)) {
          if (request.method !== 'POST') throw new ValidationError('Use POST neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const observabilidade = path === '/calculadora/observabilidade/regime-geral';
          let result;
          try {
            result = calculoTributosService.calcularRegimeGeral(await readJson(request), observabilidade);
          } catch (error) {
            if (observabilidade && error.status === 422 && Array.isArray(error.details)) {
              response = json({ errors: error.details.map(detalhe => comTipoErro(detalhe, request.url)), nest_step: 'Corrija os campos apontados antes de reenviar a operação; consulte o catálogo indicado em cada erro.' }, 422);
            } else throw error;
          }
          if (!response) {
            if (observabilidade) {
              for (const objeto of result.objetos ?? []) for (const detalhe of objeto.erros ?? []) Object.assign(detalhe, { type: tipoErro(detalhe.code, request.url) });
              log('info', 'calculation.batch-completed', { count: result.objetos.length, failed: result.objetos.filter(item => item.erros).length });
            }
            response = json({ ...result, nest_step: observabilidade ? 'Revise os estados e erros de cada item; o total é parcial e inclui somente itens calculados. Corrija as inconsistências antes de escriturar.' : 'Apuração conforme leiaute ROC; confira a memória de cálculo e os totais agregados antes de escriturar.' });
          }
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
        } else if (path === '/calculadora/observabilidade/erros') {
          if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const codigo = new URL(request.url).searchParams.get('codigo');
          const encontrado = erroService.buscarPorCodigo(codigo);
          if (!encontrado) throw new ValidationError('Erro não catalogado.', [], 404, 'NOT_FOUND');
          response = json({ ...encontrado, nest_step: 'Use título e descrição para orientar a correção da requisição; o catálogo cobre os códigos REG, CAL e VAL do Java.' });
        } else if (path === '/calculadora/download/url') {
          if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const { downloadUrl } = downloadService.resolveDownloadUrl(new URL(request.url).searchParams.get('platform') ?? undefined);
          if (!downloadUrl) {
            response = new Response(null, { status: 204 });
          } else {
            response = json({ downloadUrl, nest_step: 'A URL é a configuração vigente da plataforma; valide o destino antes de distribuir o artefato.' });
          }
        } else if (path === '/calculadora/xml/generate' || path === '/calculadora/xml/validate') {
          if (request.method === 'GET' || request.method === 'HEAD') {
            const tipos = path.endsWith('generate') ? tiposXmlService.listarGeracao() : tiposXmlService.listarValidacao();
            response = json({ tipos, nest_step: path.endsWith('generate') ? 'Use POST /calculadora/xml/generate?tipo={mnemonico} com o ROC de /calculadora/regime-geral para gerar o grupo tributário XML.' : 'Use POST /calculadora/xml/validate?tipo={mnemonico}&subtipo={grupo|nota} com o XML (application/xml) para validá-lo contra o XSD.' });
          } else if (path.endsWith('generate') && request.method === 'POST') {
            const { tipo, xml } = xmlGeracaoService.gerar(await readJson(request), new URL(request.url).searchParams.get('tipo'));
            const orientacao = `Grupo tributário XML ${tipo} gerado do ROC, sem recálculo nem assinatura. Valide-o em POST /calculadora/xml/validate?tipo=${tipo}&subtipo=grupo antes de compor o documento completo.`;
            const querXml = /application\/xml/i.test(request.headers.get('accept') ?? '') && !/application\/json/i.test(request.headers.get('accept') ?? '');
            response = querXml ? new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'x-nest-step': encodeURIComponent(orientacao) } }) : json({ tipo, xml, nest_step: orientacao });
            log('info', 'xml.generated', { tipo, formato: querXml ? 'xml' : 'json' });
          } else if (request.method === 'POST') {
            const parametros = new URL(request.url).searchParams;
            const resultado = await xmlValidacaoService.validar(await readXml(request), parametros.get('tipo'), parametros.get('subtipo'));
            response = json({ ...resultado, nest_step: `XML válido contra o schema ${resultado.subtipo} de ${resultado.tipo}. A validação XSD não substitui regras de negócio da SEFAZ nem verifica assinatura.` });
            log('info', 'xml.validated', { tipo: resultado.tipo, subtipo: resultado.subtipo, valido: true });
          } else {
            throw new ValidationError('Use GET para listar tipos ou POST para gerar/validar XML.', [], 405, 'METHOD_NOT_ALLOWED');
          }
        } else if (path === '/versao/status') {
          if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const status = await versaoOfflineService.verificarVersao();
          response = json({ ...status, nest_step: 'Indicadores falsos significam versão local divergente ou instalação online indisponível; confira a URL remota configurada.' });
        } else if (path.startsWith('/calculadora/dados-abertos/')) {
          if (!['GET', 'HEAD'].includes(request.method)) throw new ValidationError('Use GET neste endpoint.', [], 405, 'METHOD_NOT_ALLOWED');
          const url = new URL(request.url);
          const operacao = resolverDadosAbertos(path.slice('/calculadora/dados-abertos/'.length), nome => url.searchParams.get(nome) ?? undefined);
          if (!operacao) throw new ValidationError('Recurso não encontrado.', [], 404, 'NOT_FOUND');
          const out = operacao.executar();
          const warningDadosSimulados = Array.isArray(out) ? operacao.warning?.() : out.warningDadosSimulados;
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
      if (response.status === 405) {
        const soPost = path.startsWith('/calculadora/base-calculo/') || ['/calculadora/pedagio', '/calculadora/regime-geral', '/calculadora/observabilidade/regime-geral', '/calculadora/nfse/base-calculo', '/calculadora/nfse/indicador-operacao/validate'].includes(path);
        headers.set('allow', ['/calculadora/xml/generate', '/calculadora/xml/validate'].includes(path) ? 'GET, HEAD, POST' : soPost ? 'POST' : 'GET, HEAD');
      }
      log('info', 'request.completed', { status: response.status, durationMs: Date.now() - started });
      return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
    },
  };
}
