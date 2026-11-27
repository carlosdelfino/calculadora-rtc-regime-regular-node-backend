/**
 * Compõe os serviços do domínio pelo padrão Factory.
 * Centraliza a construção para permitir especializações sem acoplar o transporte.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { BaseCalculoService } from '../domain/base-calculo.js';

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
}
