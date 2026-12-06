/**
 * Catálogo de códigos de erro REG, CAL e VAL exposto pela API.
 * Porta ProblemType (códigos REG/CAL) e CodigoValidacao (códigos VAL) do
 * projeto Java, servindo à consulta GET /calculadora/observabilidade/erros.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

/**
 * Códigos REG e CAL de ProblemType que possuem CodigoErro; entradas sem
 * código (path-only) não são consultáveis, como no Java.
 * Cada item: [codigo, titulo, descricao].
 */
export const errosRegCal = Object.freeze([
  ['REG-001', 'NCM e NBS informadas simultaneamente', 'Apenas uma nomenclatura (NCM ou NBS) deve ser informada por item. A presença simultânea impede a classificação.'],
  ['REG-002', 'NCM não encontrada', 'O código NCM informado não foi localizado na base de nomenclaturas vigente para a data do fato gerador.'],
  ['REG-003', 'NBS não encontrada', 'O código NBS informado não foi localizado na base de nomenclaturas vigente para a data do fato gerador.'],
  ['REG-004', 'Situação tributária não encontrada', 'A situação tributária (CST) informada não existe na base de dados para o tributo e data do fato gerador.'],
  ['REG-005', 'Classificação tributária não encontrada', 'A classificação tributária informada não foi localizada na base vigente para a data do fato gerador.'],
  ['REG-006', 'Classificação tributária não vinculada à situação tributária', 'A classificação tributária informada não está vinculada à situação tributária selecionada.'],
  ['REG-007', 'Erro de nomenclatura', 'A nomenclatura informada apresenta inconsistência com as regras de classificação tributária vigentes.'],
  ['REG-008', 'Tratamento de classificação não encontrado', 'Não foi encontrado tratamento de classificação tributária para os parâmetros informados.'],
  ['REG-009', 'Grupo de tributação regular não informado', 'O grupo de tributação regular é obrigatório para a situação tributária selecionada e não foi informado.'],
  ['REG-010', 'Incompatibilidade com suspensão', 'A classificação tributária informada é incompatível com a situação de suspensão aplicada ao item.'],
  ['REG-011', 'NCM não vinculada', 'O código NCM informado não está vinculado a nenhuma classificação tributária vigente.'],
  ['REG-012', 'NBS não vinculada', 'O código NBS informado não está vinculado a nenhuma classificação tributária vigente.'],
  ['REG-013', 'Dados do Imposto Seletivo não informados', 'Os dados do Imposto Seletivo são obrigatórios para a classificação tributária selecionada e não foram informados.'],
  ['REG-014', 'Dados do Imposto Seletivo informados indevidamente', 'Os dados do Imposto Seletivo foram informados, mas a classificação tributária selecionada não prevê incidência.'],
  ['REG-015', 'NCM completo não informado', 'O código NCM deve ser informado com todos os dígitos (completo) para a operação solicitada.'],
  ['REG-016', 'NBS completo não informado', 'O código NBS deve ser informado com todos os dígitos (completo) para a operação solicitada.'],
  ['REG-018', 'Município não pertencente à UF', 'O município informado não pertence à UF indicada na operação.'],
  ['REG-019', 'Município não encontrado', 'O código do município informado não foi localizado na base de dados.'],
  ['REG-020', 'UF não encontrada', 'A UF informada para a operação não foi encontrada na base de dados.'],
  ['REG-021', 'Data do fato gerador não informada', 'A data do fato gerador é obrigatória e não foi informada na requisição.'],
  ['REG-022', 'Grupo de tributação regular informado indevidamente', 'O grupo de tributação regular foi informado, mas a situação tributária selecionada não o exige.'],
  ['REG-023', 'Erro genérico de validação', 'Erro de validação que não se enquadra em nenhuma categoria específica.'],
  ['REG-024', 'Campo inválido', 'O valor informado para o campo não é válido conforme as regras de negócio.'],
  ['REG-025', 'Base de cálculo não informada', 'A base de cálculo de CBS e IBS é obrigatória quando o grupo do Imposto Seletivo não é informado.'],
  ['REG-026', 'Base de cálculo inconsistente', 'A base de cálculo de CBS e IBS informada difere da soma da base de cálculo do Imposto Seletivo com o Imposto Seletivo informado.'],
  ['REG-027', 'Base de cálculo menor que a base de cálculo do Imposto Seletivo', 'A base de cálculo de CBS e IBS informada é menor que a base de cálculo do Imposto Seletivo.'],
  ['REG-028', 'Tipo de documento fiscal não encontrado', 'O tipo de documento fiscal (tpDoc) informado na operação não existe ou está fora de vigência na data do fato gerador.'],
  ['REG-029', 'Classificação tributária não vinculada ao tipo de documento', 'A classificação tributária informada não possui vínculo vigente com o tipo de documento fiscal (tpDoc) da operação.'],
  ['REG-030', 'Nomenclatura incompatível com o tipo de documento', 'A nomenclatura informada (NCM ou NBS) não é aceita para a classificação tributária no tipo de documento fiscal (tpDoc) da operação.'],
  ['REG-031', 'Nomenclatura não permitida para o tipo de documento', 'O tipo de documento fiscal (tpDoc) da operação não admite o preenchimento de NCM ou NBS.'],
  ['REG-032', 'Imposto Seletivo não admitido pelo tipo de documento', 'O NCM/NBS informado é tributado pelo Imposto Seletivo, mas o tipo de documento fiscal (tpDoc) da operação não admite Imposto Seletivo.'],
  ['REG-033', 'Nomenclatura obrigatória não informada', 'A classificação tributária possui anexo com NCM e NBS aplicáveis e exige o preenchimento de um deles, completo, para o tipo de documento fiscal (tpDoc) da operação.'],
  ['REG-034', 'Base de cálculo inconsistente', 'A base de cálculo declarada no item diverge da base calculada a partir dos componentes informados'],
  ['REG-035', 'Alíquota do Imposto Seletivo não informada', 'A NCM/NBS possui incidência do Imposto Seletivo, mas a alíquota ainda não foi definida em lei e não foi informada pelo usuário.'],
  ['REG-036', 'Alíquotas nominais informadas indevidamente', 'As alíquotas nominais não podem ser informadas para fato gerador anterior a 01/01/2027, pois a calculadora resolve as alíquotas vigentes.'],
  ['REG-037', 'Alíquotas nominais não informadas', 'As alíquotas nominais (cbs, ibsEstadual e ibsMunicipal) devem ser informadas para fato gerador a partir de 01/01/2027.'],
  ['REG-038', 'Tipo de documento fiscal não tratado', 'O tipo de documento fiscal (tpDoc) informado na operação não possui tratamento implementado na calculadora.'],
  ['CAL-001', 'Alíquota não encontrada', 'Não foi possível localizar a alíquota aplicável para os parâmetros tributários informados.'],
  ['CAL-002', 'Alíquota padrão não encontrada', 'A alíquota padrão (de referência) não foi encontrada na base para o tributo e período informados.'],
  ['CAL-003', 'Alíquota de referência não encontrada', 'A alíquota de referência necessária para o cálculo não está disponível na base de dados.'],
  ['CAL-004', 'Alíquota ad rem não encontrada', 'A alíquota ad rem (valor fixo por unidade) não foi localizada para o produto e período informados.'],
  ['CAL-005', 'Alíquota negativa', 'O cálculo resultou em uma alíquota negativa, o que indica inconsistência nos parâmetros tributários.'],
  ['CAL-006', 'Tipo de alíquota desconhecido', 'O tipo de alíquota retornado pela base de dados não é reconhecido pelo sistema.'],
  ['CAL-007', 'Classificação tributária em desenvolvimento', 'A classificação tributária informada ainda não possui implementação completa no sistema.'],
  ['CAL-008', 'Erro no avaliador de expressão aritmética', 'Ocorreu um erro ao avaliar a expressão aritmética utilizada no cálculo do tributo.'],
  ['CAL-009', 'Tratamento tributário não encontrado', 'O tratamento tributário aplicável não foi localizado para a combinação de parâmetros informada.'],
  ['CAL-010', 'Percentual de redução não encontrado', 'O percentual de redução de alíquota previsto para a classificação não foi encontrado na base.'],
  ['CAL-011', 'Fundamentação não encontrada', 'A fundamentação legal para a classificação tributária não foi localizada na base de dados.'],
  ['CAL-012', 'Tributo/situação tributária não encontrado', 'A combinação de tributo e situação tributária informada não foi localizada na base.'],
  ['CAL-999', 'Erro interno do sistema', 'Erro interno inesperado durante o processamento do cálculo. Contate o suporte se o problema persistir.'],
]);

/**
 * Códigos VAL de CodigoValidacao, associados às anotações de Bean Validation.
 * Cada item: [codigo, titulo, descricao].
 */
export const errosVal = Object.freeze([
  ['VAL-000', 'Erro de validação não categorizado', 'O tipo de validação aplicado não possui uma categoria específica.'],
  ['VAL-001', 'Campo obrigatório não informado', 'O campo marcado como obrigatório não foi preenchido na requisição.'],
  ['VAL-002', 'Campo obrigatório em branco', 'O campo não pode estar em branco ou conter apenas espaços.'],
  ['VAL-003', 'Lista ou campo não pode estar vazio', 'O campo ou lista informado não pode estar vazio.'],
  ['VAL-004', 'Tamanho fora do intervalo permitido', 'O valor informado não atende aos limites de tamanho mínimo e/ou máximo definidos.'],
  ['VAL-005', 'Valor abaixo do mínimo permitido', 'O valor informado é inferior ao mínimo aceito para o campo.'],
  ['VAL-006', 'Valor acima do máximo permitido', 'O valor informado é superior ao máximo aceito para o campo.'],
  ['VAL-007', 'Valor decimal abaixo do mínimo permitido', 'O valor decimal informado é inferior ao mínimo aceito para o campo.'],
  ['VAL-008', 'Valor decimal acima do máximo permitido', 'O valor decimal informado é superior ao máximo aceito para o campo.'],
  ['VAL-009', 'Formato inválido', 'O valor informado não atende ao padrão (formato) exigido para o campo.'],
  ['VAL-010', 'Quantidade de dígitos inválida', 'O valor informado não possui a quantidade de dígitos inteiros e/ou decimais esperada.'],
  ['VAL-011', 'E-mail inválido', 'O endereço de e-mail informado não é válido.'],
  ['VAL-012', 'Valor deve ser positivo', 'O valor informado deve ser um número positivo (maior que zero).'],
  ['VAL-013', 'Valor deve ser positivo ou zero', 'O valor informado deve ser um número positivo ou zero.'],
  ['VAL-014', 'Condição não atendida', 'A condição de validação (assert true) não foi atendida pelo valor informado.'],
  ['VAL-015', 'Condição atendida indevidamente', 'A condição de validação (assert false) foi atendida quando não deveria.'],
]);
