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
}
