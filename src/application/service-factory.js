/**
 * Compõe os serviços do domínio pelo padrão Factory.
 * Centraliza a construção para permitir especializações sem acoplar o transporte.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { BaseCalculoService } from '../domain/base-calculo.js';
import { BaseUnificadaService } from '../domain/base-unificada.js';
import { BaseUnificadaNfseService } from '../domain/base-unificada-nfse.js';
import { PedagioService } from '../domain/pedagio.js';
import { NfseApoioService } from '../domain/nfse-apoio.js';
import { DadosAbertosService } from '../domain/dados-abertos.js';
import { ClassificacoesTributariasService } from '../domain/classificacoes-tributarias.js';
import { DadosAbertosAuxiliaresService } from '../domain/dados-abertos-auxiliares.js';
import { ErroService, DownloadService, VersaoOfflineService, TiposXmlService } from '../domain/servicos-operacionais.js';
import { CalculoTributosService } from '../domain/calculo-tributos.js';
import { XmlGeracaoService } from '../domain/xml-geracao.js';
import { XmlValidacaoService } from '../domain/xml-validacao.js';
import pacote from '../../package.json' with { type: 'json' };

/**
 * Factory sem estado para a composição de serviços substituíveis.
 * Cada chamada cria uma instância independente, sem recursos para descartar.
 */
export class ServiceFactory {
  /**
   * Constrói o serviço determinístico de bases de cálculo.
   * Centraliza o ponto de substituição usado pela aplicação HTTP.
   * @returns {BaseCalculoService} Serviço sem estado de requisição.
   */
  static createBaseCalculo() {
    return new BaseCalculoService();
  }

  /**
   * Constrói o serviço de bases unificadas NF-e/NFC-e.
   * Isola sua política de contexto dos endpoints de mercadorias existentes.
   * @returns {BaseUnificadaService} Serviço determinístico sem recursos externos.
   */
  static createBaseUnificada() {
    return new BaseUnificadaService();
  }

  /**
   * Constrói o serviço de bases unificadas NFS-e.
   * Isola Simples Nacional, documentos de ajuste e locação dos demais cálculos.
   * @returns {BaseUnificadaNfseService} Serviço determinístico sem recursos externos.
   */
  static createBaseNfse() {
    return new BaseUnificadaNfseService();
  }

  /**
   * Constrói o serviço de pedágio com catálogo de localidades e alíquotas embarcado.
   * Isola o rateio geográfico por maior resto dos demais cálculos.
   * @returns {PedagioService} Serviço determinístico sem recursos externos.
   */
  static createPedagio() {
    return new PedagioService();
  }

  /**
   * Constrói o serviço de apoio NFS-e com o catálogo Flyway embarcado.
   * Isola indicadores de operação, NBS e classificações dos demais cálculos.
   * @returns {NfseApoioService} Serviço de consultas e base simples de NFS-e.
   */
  static createNfseApoio() {
    return new NfseApoioService();
  }

  /**
   * Constrói o serviço de dados abertos com o catálogo Flyway embarcado.
   * Isola localidades e nomenclaturas NCM/NBS dos demais serviços.
   * @returns {DadosAbertosService} Serviço de consultas de dados abertos.
   */
  static createDadosAbertos() {
    return new DadosAbertosService();
  }

  /**
   * Constrói o serviço de situações e classificações tributárias com o catálogo Flyway embarcado.
   * Isola CST, cClassTrib e validade por DF-e das consultas de nomenclatura.
   * @returns {ClassificacoesTributariasService} Serviço imutável de consultas de dados abertos.
   */
  static createClassificacoesTributarias() {
    return new ClassificacoesTributariasService();
  }

  /**
   * Constrói o serviço de catálogos auxiliares e validadores de dados abertos.
   * Recebe a versão da aplicação do package.json e o ambiente por variável,
   * mantendo o contrato de /versao idêntico ao do Java (info.app.version).
   * @param {object} [deps] {catalogo, classificacoes, versaoApp, ambiente} substituíveis em testes.
   * @returns {DadosAbertosAuxiliaresService} Serviço imutável de dados abertos auxiliares.
   */
  static createDadosAbertosAuxiliares(deps = {}) {
    return new DadosAbertosAuxiliaresService({
      versaoApp: pacote.version,
      ambiente: process.env.RTC_AMBIENTE ?? 'online',
      ...deps,
    });
  }

  /**
   * Constrói o resolvedor do catálogo de erros REG/CAL/VAL.
   * @returns {ErroService} Serviço sem estado de consulta de erros.
   */
  static createErro() {
    return new ErroService();
  }

  /**
   * Constrói o resolvedor de URL de download por plataforma.
   * O mapa vem de RTC_DOWNLOAD_PLATFORMS (JSON {"nome":"url"}), espelhando
   * application.download.platforms do Java; vazio quando não configurado.
   * @param {object} [deps] {plataformas} substituível em testes.
   * @returns {DownloadService} Serviço sem estado de resolução de plataformas.
   */
  static createDownload(deps = {}) {
    let plataformas = {};
    try { plataformas = JSON.parse(process.env.RTC_DOWNLOAD_PLATFORMS ?? '{}'); } catch { plataformas = {}; }
    return new DownloadService({ plataformas, ...deps });
  }

  /**
   * Constrói o comparador de versões do modo offline.
   * A consulta remota usa RTC_VERSAO_URL (padrão: piloto online do Java) com
   * tempo limite de 10s (read-timeout do Java); local vem do próprio /versao.
   * @param {object} [deps] {consultarRemota, versaoLocal, versaoApp} substituíveis em testes.
   * @returns {VersaoOfflineService} Serviço sem estado de comparação de versões.
   */
  static createVersaoOffline(deps = {}) {
    const urlRemota = process.env.RTC_VERSAO_URL ?? 'https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api/calculadora/dados-abertos/versao';
    return new VersaoOfflineService({
      versaoApp: pacote.version,
      versaoLocal: () => {
        const { versaoDb, dataVersaoDb } = ServiceFactory.createDadosAbertosAuxiliares().consultarVersao();
        return { versaoDb, dataVersaoDb };
      },
      consultarRemota: async () => {
        const sinal = AbortSignal.timeout(10_000);
        const resposta = await fetch(urlRemota, { signal: sinal });
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
        return resposta.json();
      },
      ...deps,
    });
  }

  /**
   * Constrói o serviço de listagem de tipos de documento XML.
   * @returns {TiposXmlService} Catálogo estático portado do enum TipoDocumento Java.
   */
  static createTiposXml() {
    return new TiposXmlService();
  }

  /**
   * Constrói o gerador XML dos sete documentos sem recursos externos ou estado compartilhado.
   * @returns {XmlGeracaoService} Port do XmlService.gerarXml Java (Strategy por documento).
   */
  static createXmlGeracao() {
    return new XmlGeracaoService();
  }

  /**
   * Constrói o validador XSD com cache próprio de catálogos imutáveis por documento.
   * @returns {XmlValidacaoService} Port do XmlService.validarXml Java, sem I/O de arquivos.
   */
  static createXmlValidacao() {
    return new XmlValidacaoService();
  }

  /**
   * Constrói o serviço de apuração final de tributos do regime geral.
   * Os interruptores de IBS e memória de cálculo vêm de RTC_*
   * (application-*.yml do Java); os catálogos Flyway ficam embarcados.
   * @param {object} [deps] {calculoIbsHabilitado, memoriaCalculoHabilitada, catalogos} substituíveis em testes.
   * @returns {CalculoTributosService} Serviço sem estado de requisição.
   */
  static createCalculoTributos(deps = {}) {
    return new CalculoTributosService({
      calculoIbsHabilitado: process.env.RTC_IBS_ENABLED !== 'false',
      memoriaCalculoHabilitada: process.env.RTC_MEMORIA_CALCULO_ENABLED !== 'false',
      ...deps,
    });
  }
}
