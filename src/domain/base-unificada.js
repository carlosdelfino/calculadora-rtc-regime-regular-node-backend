/**
 * Porta as bases RG, IS e SN de BaseCalculoUnificadaService e ElementoBaseCalculo.
 * Mantém seleção contextual, avisos e arredondamento do endpoint NF-e/NFC-e Java.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { FiscalDecimal } from './fiscal-decimal.js';

const rules = [
  { field: 'vProd', sign: 1n, bases: ['RG', 'IS', 'SN'], start: 2026, end: 2033 },
  { field: 'vFrete', sign: 1n, bases: ['RG', 'IS', 'SN'], start: 2026, end: 2033 },
  { field: 'vSeg', sign: 1n, bases: ['RG', 'IS', 'SN'], start: 2026, end: 2033 },
  { field: 'vOutro', sign: 1n, bases: ['RG', 'IS', 'SN'], start: 2026, end: 2033 },
  { field: 'vII', sign: 1n, bases: ['RG', 'IS'], start: 2026, end: 2033, nature: 'BEM', model: 55 },
  { field: 'vIS', sign: 1n, bases: ['RG', 'SN'], start: 2027, end: 2033 },
  { field: 'vDesc', sign: -1n, bases: ['RG', 'IS', 'SN'], start: 2026, end: 2033 },
  { field: 'vPIS', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2026 },
  { field: 'vCOFINS', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2026 },
  { field: 'vICMS', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2032, nature: 'BEM' },
  { field: 'vICMSUFDest', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2032, nature: 'BEM', model: 55 },
  { field: 'vFCP', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2032, nature: 'BEM' },
  { field: 'vFCPUFDest', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2032, nature: 'BEM', model: 55 },
  { field: 'vICMSMono', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2032, nature: 'BEM' },
  { field: 'vISSQN', sign: -1n, bases: ['RG', 'IS'], start: 2026, end: 2032, nature: 'SERVICO' },
];

function ignoredReason(rule, year, nature, model) {
  if (year < rule.start || year > rule.end) return `Campo ${rule.field} não compõe as bases para o ano ${year} (vigência ${rule.start}–${rule.end}) e foi ignorado no cálculo`;
  if (rule.nature && rule.nature !== nature) return `Campo ${rule.field} não compõe as bases para a natureza ${nature} (aplicável apenas a ${rule.nature}) e foi ignorado no cálculo`;
  if (rule.model && rule.model !== model) return `Campo ${rule.field} não compõe as bases para o documento modelo ${model} e foi ignorado no cálculo`;
  return null;
}

function validateContext(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Informe um objeto JSON.');
  const unknown = Object.keys(input).filter(field => !['anoFatoGerador', 'tipoDocumento', 'natureza', ...fields].includes(field));
  if (unknown.length) throw new ValidationError('Existem campos desconhecidos.', unknown.map(field => ({ field })));
  if (!Number.isInteger(input.anoFatoGerador) || input.anoFatoGerador < 1 || input.anoFatoGerador > 9999) throw new ValidationError('Informe ano inteiro entre 1 e 9999.', [{ field: 'anoFatoGerador' }]);
  if (![55, 65].includes(input.tipoDocumento)) throw new ValidationError('Tipo de documento deve ser 55 (NF-e) ou 65 (NFC-e).', [{ field: 'tipoDocumento' }]);
  const nature = typeof input.natureza === 'string' ? input.natureza.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase() : '';
  if (!['BEM', 'SERVICO'].includes(nature)) throw new ValidationError('Natureza deve ser BEM ou SERVICO.', [{ field: 'natureza' }]);
  return nature;
}

/**
 * Serviço de domínio sem estado, composto pela Factory.
 * Usa o catálogo como Strategy para selecionar os componentes aplicáveis a cada base.
 */
export class BaseUnificadaService {
  /**
   * Descreve o contrato flat da base unificada.
   * Retorna cópias simples, sem expor o catálogo mutável nem seus BigInts.
   * @returns {{campos: string[]}} Componentes monetários aceitos no endpoint.
   */
  describe() {
    return { campos: rules.map(rule => rule.field) };
  }

  /**
   * Calcula as três bases preservando as regras específicas do endpoint Java.
   * Nulos valem zero; campos inaplicáveis não zero geram avisos; bases negativas são permitidas.
   * @param {object} input Contexto obrigatório e componentes monetários flat opcionais.
   * @returns {{baseRG: string, baseIS: string, baseSN: string, avisos: string[]}} Bases HALF_EVEN e avisos.
   * @throws {ValidationError} Contexto, formato ou componentes inválidos.
   * @example service.calculate({ anoFatoGerador: 2026, tipoDocumento: 55, natureza: 'bem', vProd: '1000' });
   */
  calculate(input) {
    const nature = validateContext(input, this.describe().campos);
    const bases = { RG: 0n, IS: 0n, SN: 0n };
    const avisos = [];
    for (const rule of rules) {
      const value = FiscalDecimal.parse(input[rule.field] ?? '0', rule.field);
      if (value === 0n) continue;
      const reason = ignoredReason(rule, input.anoFatoGerador, nature, input.tipoDocumento);
      if (reason) { avisos.push(reason); continue; }
      for (const base of rule.bases) bases[base] += rule.sign * value;
    }
    return { baseRG: FiscalDecimal.publish(bases.RG), baseIS: FiscalDecimal.publish(bases.IS), baseSN: FiscalDecimal.publish(bases.SN), avisos };
  }
}
