/**
 * Representa rejeições de entrada com diagnóstico seguro para a camada HTTP.
 * Evita acoplar os serviços fiscais aos transportes e provedores de hospedagem.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
export class ValidationError extends Error {
  constructor(message, details = [], status = 422, code = 'INVALID_INPUT') {
    super(message);
    this.details = details;
    this.status = status;
    this.code = code;
  }
}
