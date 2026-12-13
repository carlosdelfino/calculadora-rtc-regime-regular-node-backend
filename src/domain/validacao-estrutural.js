/**
 * Validação estrutural equivalente ao Bean Validation do Java para a entrada
 * da calculadora (OperacaoInput e ItemOperacaoInput), produzindo códigos VAL
 * do CodigoValidacao e acumulando todas as violações por item, como faz o
 * ItemCollector + jakarta.validation no modo observabilidade.
 * Não substitui as regras de negócio: a validação estrutural roda primeiro e
 * uma violação aqui impede o cálculo do item, como no Java.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

/** Títulos dos códigos VAL, espelho de CodigoValidacao.getTitulo. */
const TITULOS = {
  'VAL-000': 'Erro de validação não categorizado',
  'VAL-001': 'Campo obrigatório não informado',
  'VAL-003': 'Lista ou campo não pode estar vazio',
  'VAL-004': 'Tamanho fora do intervalo permitido',
  'VAL-005': 'Valor abaixo do mínimo permitido',
  'VAL-006': 'Valor acima do máximo permitido',
  'VAL-009': 'Formato inválido',
  'VAL-010': 'Quantidade de dígitos inválida',
  'VAL-013': 'Valor deve ser positivo ou zero',
};

const detalhe = (code, campo, msg, recebido, pointer) => ({
  code,
  title: TITULOS[code] ?? TITULOS['VAL-000'],
  detail: recebido !== undefined && recebido !== null ? `Campo '${campo}' ${msg}, recebido: '${recebido}'` : `Campo '${campo}' ${msg}`,
  pointer,
});

const nulo = v => v === null || v === undefined;
const numeroValido = v => typeof v === 'number' ? Number.isFinite(v) : /^-?\d+(\.\d+)?$/.test(String(v ?? '').trim());
const digitosInvalidos = (valor, inteiros, fracao) => {
  if (nulo(valor)) return false;
  if (!numeroValido(valor)) return true;
  const [i, f = ''] = String(valor).replace('-', '').split('.');
  return i.length > inteiros || f.length > fracao;
};

/**
 * @param {object} ctx {campo (nome lógico), pointer (JSON Pointer do campo), valor}.
 * Regras espelham anotações: notNull(VAL-001), padraoSoDigitos(VAL-009),
 * tamanho(VAL-004), minimo/maximo(VAL-005/006), positivoOuZero(VAL-013),
 * digitos(VAL-010).
 */
function validarCampo({ campo, pointer, valor, notNull = false, padraoSoDigitos = false, tamanho = null, minimo = null, maximo = null, positivoOuZero = false, digitos = null }) {
  const erros = [];
  if (nulo(valor) || valor === '') {
    if (notNull) erros.push(detalhe('VAL-001', campo, 'não pode ser nulo', valor, pointer));
    return erros;
  }
  if (padraoSoDigitos && !/^\d+$/.test(String(valor))) erros.push(detalhe('VAL-009', campo, 'Informar somente dígitos', valor, pointer));
  if (tamanho && (String(valor).length < tamanho[0] || String(valor).length > tamanho[1])) erros.push(detalhe('VAL-004', campo, `tamanho deve ser entre ${tamanho[0]} e ${tamanho[1]}`, valor, pointer));
  if (minimo !== null && typeof valor === 'number' && valor < minimo) erros.push(detalhe('VAL-005', campo, `deve ser maior que ou igual a ${minimo}`, valor, pointer));
  if (maximo !== null && typeof valor === 'number' && valor > maximo) erros.push(detalhe('VAL-006', campo, `deve ser menor que ou igual a ${maximo}`, valor, pointer));
  if (positivoOuZero && numeroValido(valor) && Number(valor) < 0) erros.push(detalhe('VAL-013', campo, 'deve ser maior que ou igual a 0', valor, pointer));
  if (digitos && digitosInvalidos(valor, digitos[0], digitos[1])) erros.push(detalhe('VAL-010', campo, `valor fora do limite (esperado: <${digitos[0]} dígitos>.<${digitos[1]} dígitos>)`, valor, pointer));
  return erros;
}

const CST = { notNull: true, padraoSoDigitos: true, tamanho: [3, 3] };
const CLTR = { notNull: true, padraoSoDigitos: true, tamanho: [6, 6] };
const BC = { notNull: false, positivoOuZero: true, digitos: [13, 2] };
const QTD = { digitos: [11, 4] };
const NOMINAL = { positivoOuZero: true, digitos: [3, 4] };

/**
 * Valida um ItemOperacaoInput e devolve todas as violações, como a Bean
 * Validation do Java. Retorna [{code, title, detail, pointer}] — vazio quando válido.
 * @param {unknown} item Item da posição index.
 * @param {number} index Índice 0-based do item na lista enviada.
 */
export function validarItem(item, index) {
  const base = `#/itens/${index}`;
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return [detalhe('VAL-000', `itens[${index}]`, 'não é um objeto válido', item, base)];
  }
  const ctx = (campo, valor, regras) => validarCampo({ campo, pointer: `${base}/${campo}`, valor, ...regras });
  const erros = [
    ...ctx('numero', item.numero, { notNull: true, minimo: 1, maximo: 9999999 }),
    ...ctx('cst', item.cst, CST),
    ...ctx('cClassTrib', item.cClassTrib, CLTR),
    ...ctx('baseCalculo', item.baseCalculo, BC),
    ...ctx('quantidade', item.quantidade, QTD),
  ];
  if (item.impostoSeletivo && typeof item.impostoSeletivo === 'object') {
    const is = item.impostoSeletivo;
    const ictx = (campo, valor, regras) => validarCampo({ campo: `impostoSeletivo.${campo}`, pointer: `${base}/impostoSeletivo/${campo}`, valor, ...regras });
    erros.push(
      ...ictx('cst', is.cst, CST),
      ...ictx('cClassTrib', is.cClassTrib, CLTR),
      ...ictx('baseCalculo', is.baseCalculo, { ...BC, notNull: true }),
      ...ictx('quantidade', is.quantidade, QTD),
      ...ictx('impostoInformado', is.impostoInformado, BC),
    );
  }
  if (item.tributacaoRegular && typeof item.tributacaoRegular === 'object') {
    const tr = item.tributacaoRegular;
    erros.push(
      ...validarCampo({ campo: 'tributacaoRegular.cst', pointer: `${base}/tributacaoRegular/cst`, valor: tr.cst, ...CST }),
      ...validarCampo({ campo: 'tributacaoRegular.cClassTrib', pointer: `${base}/tributacaoRegular/cClassTrib`, valor: tr.cClassTrib, ...CLTR }),
    );
  }
  if (item.aliquotasNominais && typeof item.aliquotasNominais === 'object') {
    const an = item.aliquotasNominais;
    for (const campo of ['cbs', 'ibsEstadual', 'ibsMunicipal']) {
      erros.push(...validarCampo({ campo: `aliquotasNominais.${campo}`, pointer: `${base}/aliquotasNominais/${campo}`, valor: an[campo], ...NOMINAL }));
    }
    if (an.impostoSeletivo && typeof an.impostoSeletivo === 'object') {
      erros.push(...validarCampo({ campo: 'aliquotasNominais.impostoSeletivo.adValorem', pointer: `${base}/aliquotasNominais/impostoSeletivo/adValorem`, valor: an.impostoSeletivo.adValorem, ...NOMINAL }));
    }
  }
  if (item.gComponentesBC && typeof item.gComponentesBC === 'object') {
    for (const [campo, valor] of Object.entries(item.gComponentesBC)) {
      if (typeof valor === 'string' || typeof valor === 'number') {
        erros.push(...validarCampo({ campo: `gComponentesBC.${campo}`, pointer: `${base}/gComponentesBC/${campo}`, valor, positivoOuZero: true }));
      }
    }
  }
  return erros;
}

/**
 * Valida os campos globais de OperacaoInput, ignorando itens (validados por
 * item, como em validarCamposGlobais do Java).
 * @param {object} operacao Documento da operação.
 * @returns {Array<{code,title,detail,pointer}>} Violações globais.
 */
export function validarOperacao(operacao) {
  const erros = [];
  const ctx = (campo, valor, regras) => validarCampo({ campo, pointer: `#/${campo}`, valor, ...regras });
  erros.push(
    ...ctx('id', operacao?.id, { notNull: true }),
    ...ctx('versao', operacao?.versao, { notNull: true }),
    ...ctx('municipio', operacao?.municipio, { notNull: true, minimo: 0, maximo: 9999999 }),
    ...ctx('uf', operacao?.uf, { tamanho: [2, 2] }),
    ...ctx('tpDoc', operacao?.tpDoc, { minimo: 1, maximo: 999 }),
  );
  if (!Array.isArray(operacao?.itens) || operacao.itens.length === 0) {
    erros.push(detalhe('VAL-003', 'itens', 'não pode estar vazio', operacao?.itens, '#/itens'));
  }
  if (operacao?.gCompraGov !== undefined) {
    erros.push(...validarCampo({ campo: 'gCompraGov.tpEnteGov', pointer: '#/gCompraGov/tpEnteGov', valor: operacao.gCompraGov?.tpEnteGov, notNull: true }));
  }
  return erros;
}
