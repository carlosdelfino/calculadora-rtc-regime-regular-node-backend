![header](https://capsule-render.vercel.app/api?type=waving&color=gradient&height=200&section=header&text=Backend%20—%20Calculadora%20RTC&fontSize=36&fontAlignY=35&animation=twinkling)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
![Language: Portuguese](https://img.shields.io/badge/Language-Portuguese-brightgreen.svg)
![Status](https://img.shields.io/badge/Status-Ongoing-yellow)
![Node](https://img.shields.io/badge/Node.js-22-brightgreen)
![visitors](https://visitor-badge.laobi.icu/badge?page_id=RapportTecnologia.calculadora-rtc-regime-regular-node-backend_readme)

# Backend — Calculadora RTC, Regime Regular (Node.js)

API da **Calculadora da Reforma Tributária do Consumo (RTC) — Regime Regular**,
implementada em Node.js. Este repositório é um **submódulo** do monorepo
[calculadora-rtc-regime-regular-node](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node)
e um **port** do projeto original em Java:
[ReceitaFederal/calculadora-rtc-regime-regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular).

## Observabilidade incremental — pacote 11

`POST /calculadora/observabilidade/regime-geral`: mesma entrada da apuração convencional, saída por item com `estadoItem`, `tribCalc` ou `erros` (`code`, `title`, `detail`, `pointer`). HTTP 200 admite falhas individuais. O total inclui apenas sucessos e fica null sem itens calculados. Erros globais interrompem o lote. Acesso público, sem autenticação; Fetch independente do provedor, limite de 64 KiB e logs somente com contagens. OpenAPI/Swagger/ReDoc descrevem o contrato.

Desde o pacote 12, a validação estrutural equivalente ao Bean Validation acumula todas as violações por item com códigos VAL (`domain/validacao-estrutural.js`); erros globais de validação ou de negócio interrompem com 422 e corpo `{ errors: [...] }` no leiaute ErroDetalhe (`type` apontando o catálogo, `title`, `code`, `pointer`, `detail`); erros por item também carregam `type`. O pacote 13 mapeia REG-001 a REG-006 com títulos de ProblemType Java no modo observabilidade, sem mudar os erros HTTP convencionais. O pacote 14 estende o mapeamento aos demais erros de negócio já alcançados (REG-008 a REG-013, REG-015/016, REG-018 a REG-021, REG-025 a REG-030, REG-032 a REG-038 e CAL-001/CAL-003/CAL-010) e adota o `campoDefault` do Java no pointer (ex.: `#/itens/1/baseCalculo`). O fluxo de negócio retorna o primeiro erro por item, como o Java. Demais serializadores XML e validação XSD permanecem pendentes; o pacote 18 disponibiliza BPe normal. Valide com `npm test`; cenários RTC-035 em `test/calculo-tributos.test.js`.

## Pacote 22 — validações, tipos de DF-e e IS sem valor como no Java (0.20.0)

`test/calculo-validacoes-java.test.js` usa os vetores `entradas/validacoes` e
`entradas/indicadores` do Java 1.8.0 como testes diferenciais:

- **19 vetores de rejeição** com o código do `ProblemType` Java (REG-001 a REG-027,
  CAL-007) e o mesmo status HTTP; vetores `@Disabled` no Java (5, 9, 14 e 16) ficam de fora.
- **Tipos de DF-e:** os 11 tratados (55, 57, 62, 63, 65, 66, 67, 75, 76, 83, 91)
  calculam; os não tratados (77, 94, 95, 96) retornam **422** REG-038 (antes 400).
- **Falta de implementação:** classificação com ajuste não implementado retorna
  **422** CAL-007 com `estadoItem` NAO_IMPLEMENTADO (antes 500).
- **Alíquotas nominais por ano:** os 11 cenários do teste Java, inclusive a
  ordem de validação do grupo IS (CST, classificação e vínculo antes da alíquota).
- **IS sem valor no catálogo:** o gerador passa a aplicar o callback
  `afterMigrate.sql` do Java, que anula `AARE_VALOR`/`AADV_VALOR` do IS (ainda não
  definidos em lei). A partir de 2028, IS exige alíquota nominal (REG-035);
  dados abertos informam incidência ad rem sem valor (`aliquotaAdRem: null`).
- **Indicadores gRed/gDif:** os quatro cenários do Java conferem.

## Pacote 21 — paridade com o Java 1.8.0 e vetores de regressão (0.19.0)

Sincroniza o motor com a release 1.8.0 do projeto Java (2026-12-31) e passa a
usar os gabaritos completos do Java como teste diferencial (`test/calculo-paridade-java.test.js`):

- **Catálogos regenerados** do Flyway V0078: referência 2027 (CBS 10,4%, IBS UF e
  municipal 0,05%), redutor de compras governamentais 39,70% em 2027 e vigência
  do Imposto Seletivo a partir de 2027-03-01.
- **Alíquotas nominais:** proibidas até 2027 (REG-036) e exigidas a partir de
  2028 (REG-037), como `ANO_LIMITE_SUPERIOR_ALIQUOTAS_NOMINAIS`; em 2027 valem as
  referências do catálogo.
- **REG-014 desativado:** grupo `impostoSeletivo` sem incidência na NCM/NBS é
  validado (CST/cClassTrib) e ignorado no cálculo, como no Java.
- **IBSCBS sempre presente:** CST sem grupo (ex.: 400/410) emite `IBSCBS` só com
  CST e cClassTrib (`CalculoTributoService.getIBSCBS`).
- **Compras governamentais:** consórcio (5) e Comitê Gestor (6) equivalem a
  Município, DF (3) a Estado (`tipoEnteEquivalente`); redistribuição dos valores
  efetivos a partir de 2027-03-01; `tpOperGov` fora de 1–5 é rejeitado (400).

Evidência RTC-055: os seis entes de compras governamentais (regime geral e
observabilidade) e o lote de regressão de 262 itens de 2028 coincidem com os
gabaritos do Java, inclusive totais, ignorando só `memoriaCalculo` e
`calculoSimulado`, como o próprio teste Java. Vetores `@Disabled` no Java
(`Teste_totais_1`, `Teste_510002_1`, `Teste_620001_1`) não são usados.

## Pacote 20 — validação XML contra XSD (0.18.0)

`POST /calculadora/xml/validate?tipo={nfe|nfce|nfse|cte|cte-simplificado|bpe|bpe-tm|nf3e}&subtipo={grupo|nota}`
porta `XmlService.validarXml`. Corpo `application/xml` (ou `text/xml`), até 1 MiB.

- **Schemas oficiais compilados:** `scripts/gerar-esquemas-xsd.mjs` lê os
  `grupo.xsd`/`nota.xsd` do Java e seus includes/imports (inclusive xmldsig e
  inclusões camaleão), remove anotações e grava `src/data/xsd/{tipo}.js`
  (688 KB no total, ~12 KB gzip por documento), carregados sob demanda por
  importação estática — portável para Workers/Vercel, sem leitura de arquivos.
- **Parser seguro** (`domain/xml/parser-xml.js`): XML 1.0 com namespaces,
  somente UTF-8, rejeita DOCTYPE/entidades (como o `disallow-doctype-decl` do
  Java), limita profundidade e informa linha/coluna.
- **Validador** (`domain/xml/validador-xsd.js`): sequence, choice, any
  (strict/lax/skip, `##any`/`##other`), complexContent/simpleContent,
  atributos (obrigatórios, fixos, não declarados), whiteSpace, enumeration,
  pattern (tradução do dialeto XSD em `regex-xsd.js`), length/minLength/
  maxLength (octetos para base64Binary), minInclusive, ID e unique. Casamento
  determinístico (regra UPA), sem retrocesso; NF-e completa em ~10 ms.
- **Resposta:** 200 `{ valido: true, tipo, subtipo, nest_step }` (o Java retorna
  o literal `true`); 422 `XML_INVALIDO` com a mensagem no formato do Java
  ("Erro na validação do XML: Erro na linha L, coluna C: cvc-...") e
  `details [{ field: "xml", linha, coluna, regra }]`; 400 `INVALID_PARAMETER`
  para tipo/subtipo desconhecido; 400 `INVALID_XML`; 415; 413.
- **Diferenças conhecidas:** textos das mensagens são próprios (em português,
  sem repetir valores do documento) e não os do Xerces; os códigos `cvc-*` e a
  posição seguem a mesma convenção. Não verifica assinatura nem regras SEFAZ.

Validação RTC-053: `test/xml-validacao.test.js` — os 17 XMLs válidos de
`src/test/resources/xml` do Java (grupo e nota, 8 documentos) e os 7 gerados
pelo pacote 19 passam; mutações cobrem padrão, enumeração, ordem, conteúdo
incompleto, elemento/atributo extra, atributo obrigatório, texto indevido,
maxOccurs 990, raiz/namespace, chave de acesso, unique de `nItem` e DOCTYPE.

## Pacote 19 — geração XML dos sete documentos (0.17.0)

`POST /calculadora/xml/generate?tipo={nfe|nfce|cte|cte-simplificado|bpe|bpe-tm|nf3e}`
porta `XmlService.gerarXml` e os sete serializadores Java em
`domain/xml-geracao.js` (`XmlGeracaoService`, Strategy por documento, criado por
`ServiceFactory.createXmlGeracao()`). Substitui o `XmlBpeService` do pacote 18.

- **Modelos gerados, não transcritos:** `scripts/gerar-esquemas-xml.mjs` lê as
  classes JAXB (`propOrder`, campos, `@XmlAttribute`, listas, enums) e grava
  `src/data/xml-esquemas.js`. Reexecute após mudanças nos modelos Java:
  `node scripts/gerar-esquemas-xml.mjs ../../calculadora-rtc-regime-regular-java`.
- **Paridade verificada:** para o ROC `entradas/xml/entrada.json` do Java, os
  sete XMLs são idênticos byte a byte aos de referência (`entradas/xml/*.xml`,
  copiados em `test/fixtures/java-xml/`), exceto pela normalização CRLF→LF.
  Saída com recuo de 2 espaços e declaração `standalone="yes"`, como o JAXB;
  o pacote 18 gerava XML compacto e passou a seguir o mesmo formato.
- **Regras dos serviços Java:** cte, cte-simplificado, bpe e bpe-tm exigem
  exatamente um item; nfe, nfce, bpe-tm e nf3e exigem `total.tribCalc`; nfce
  não tem `ide`; `nObj` vira `nItem` (NF-e, NFC-e, NF3e) ou `nViagem` (BPe TM);
  NF3e agrupa todos os itens em um único `NFdet` e BPe TM em um `detBPeTM`.
- **Formatação numérica:** textos são preservados. Números JSON (como os que
  o `/calculadora/regime-geral` do Node devolve) são formatados pelos
  serializers do ROC Java: `v*` com 2 casas, `p*`/`adRem*`/`qBCMono*` com 2 a 4,
  `qTrib` inteiro ou 4 casas (HALF_EVEN). Assim o ROC do Node gera o mesmo XML
  que o ROC textual do Java.
- **Formato de resposta:** JSON `{ tipo, xml, nest_step }` por padrão; com
  `Accept: application/xml`, o XML bruto (como o Java) e a orientação em
  `x-nest-step` (URL-encoded). Mnemonico sem diferenciar maiúsculas.
- **Segurança:** tags fixas pela árvore gerada, escape de texto e atributos,
  escalares até 128 caracteres XML 1.0, sem notação exponencial, enum
  `indDoacao` (NF3e) e competência `AAAA-MM`. Erros 422 `INVALID_ROC`/
  `XML_TYPE_NOT_SUPPORTED` com o campo, sem ecoar valores; logs só com tipo e
  formato. Guarda mais estrita que o Java: exige IBSCBS com CST e cClassTrib.

Validação RTC-051: `test/xml-geracao.test.js` (vetores Java, ROC numérico,
cardinalidade, escape, HTTP JSON/XML e ROC do regime-geral do Node).

## Pacote 18 — geração do fragmento tributário BPe (0.16.0)

`POST /calculadora/xml/generate?tipo=bpe` porta `BpeXmlService` e os tipos
JAXB `bpe.normal`. Recebe um ROC com exatamente um item contendo
`tribCalc.IBSCBS.CST` e `cClassTrib`. Serializa `infBPe` no namespace BPe,
`ide/gCompraGov` opcional, `imp/IBSCBS`, grupos IBS UF/municipal/CBS,
diferimento, devolução, redução, tributação regular, compra governamental e
estorno. Campos fora do modelo XML são ignorados, como no mapeamento Java.

O domínio `XmlBpeService` é criado por `ServiceFactory.createXmlBpe()`, sem
I/O ou dependências de runtime. Strings decimais preservam a representação;
`oper.gCompraGov.pRedutor` usa HALF_EVEN com 2 a 4 casas, como no Java.
Códigos governamentais: `tpEnteGov` inteiro 1–6 e `tpOperGov` inteiro 1–5.

Exemplo mínimo de serialização (não de validação fiscal):

```http
POST /calculadora/xml/generate?tipo=bpe
Content-Type: application/json

{"objetos":[{"nObj":1,"tribCalc":{"IBSCBS":{"CST":"000","cClassTrib":"000001"}}}]}
```

**Diferença deliberada do Java:** a resposta é JSON `{ tipo: "bpe", xml,
nest_step }`, não `application/xml`, preservando a orientação da API Node.
O campo `xml` contém somente o fragmento tributário: não é um bilhete completo,
não é assinado, não é validado por XSD e não recalcula os tributos recebidos.
O exemplo mínimo pode não atender ao XSD; serve para demonstrar o mapeamento.

Acesso público, sem autenticação, nível de agente público e uso humano
permitido. Corpo até 64 KiB; somente JSON, campos escalares de até 128
caracteres compatíveis com XML 1.0, nomes de tags fixos e escape de texto.
Entrada malformada retorna 422 `INVALID_ROC` com detalhes por campo; tipo
omitido ou diferente de `bpe` retorna 422 `XML_TYPE_NOT_SUPPORTED`.
Demais serializadores e `POST /calculadora/xml/validate` permanecem pendentes
(este último retorna 405). Não há leitura de XML nem resolução de entidades.
Logs contêm request ID, tipo, quantidade e status, nunca o ROC ou o XML.

Validação RTC-049: `npm run test:coverage`, incluindo unidade, HTTP,
limites de entrada e os adaptadores locais Worker/Vercel. Não foi executado
um comparativo automatizado com o runtime Java nem validação XSD neste pacote.

## Requisitos

- Node.js 22 (ver `.nvmrc` — com nvm: `nvm use`)

## Executar e verificar

Com Node 22 ativo, execute a partir da raiz do monorepo:

```bash
npm --prefix backend ci
npm --prefix frontend ci
npm run build
npm test
npm start
```

Abra `http://127.0.0.1:3000`. `HOST` e `PORT` configuram o servidor local;
para contêineres use `HOST=0.0.0.0`. O backend não exige dependências de produção.
O build do frontend grava diretamente em `backend/public/`, ignorado no Git.
Não armazene dados privados nessa pasta. Sem build, a API funciona e a página retorna 404.

## Funcionalidades portadas

- `POST /calculadora/base-calculo/cbs-ibs-mercadorias`
- `POST /calculadora/base-calculo/is-mercadorias`
- `POST /calculadora/base-calculo/base-calculo-unificada`
- `POST /calculadora/base-calculo/base-calculo-unificada-nfse`
- `POST /calculadora/regime-geral`
- `POST /calculadora/pedagio`
- `POST /calculadora/nfse/base-calculo`
- `POST /calculadora/nfse/indicador-operacao/validate`
- `GET /calculadora/nfse/local-operacao?cIndOp=&dataOcorrenciaFatoGerador=`
- `GET /calculadora/nfse/indicador-operacao?dataOcorrenciaFatoGerador=&nbs=`
- `GET /calculadora/nfse/locais-fornecimento[?codigo=]`
- `GET /calculadora/nfse/locais-incidencia[?codigo=]`
- `GET /calculadora/nfse/situacoes-classificacoes-tributarias?nbs=&dataOcorrenciaFatoGerador=`
- `GET /calculadora/dados-abertos/ufs`
- `GET /calculadora/dados-abertos/ufs/municipios?siglaUf=`
- `GET /calculadora/dados-abertos/ncm?ncm=&data=`
- `GET /calculadora/dados-abertos/ncm/vigentes?data=`
- `GET /calculadora/dados-abertos/nbs?nbs=&data=`
- `GET /calculadora/dados-abertos/nbs/lista?data=`
- `GET /calculadora/dados-abertos/nbs-aplicaveis?cClassTrib=&data=`
- `GET /calculadora/dados-abertos/situacoes-tributarias/{cbs-ibs,is}?siglaDfe=&data=`
- `GET /calculadora/dados-abertos/situacoes-tributarias/imposto-seletivo?data=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/{cbs-ibs,imposto-seletivo}?data=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/{cbs-ibs,is}/class-trib/{cClassTrib}?data=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/{cbs-ibs,imposto-seletivo}/{cst}?data=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/{siglaDfe}/{cClassTrib}?data=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/{idSituacaoTributaria}?data=` (legado)
- `GET /calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/por-atores?data=&fornecedor=&adquirente=&siglaDfe=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/nbs?nbs=&data=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/nbs-aplicavel?cClassTrib=&nbs=&dataOcorrenciaFatoGerador=`
- `GET /calculadora/dados-abertos/classificacoes-tributarias/ncm-aplicavel?cClassTrib=&ncm=&dataOcorrenciaFatoGerador=`
- `GET /calculadora/dados-abertos/fundamentacoes-legais?data=`
- `GET /calculadora/dados-abertos/aliquota-uniao?data=`
- `GET /calculadora/dados-abertos/aliquota-uf?codigoUf=&data=`
- `GET /calculadora/dados-abertos/aliquota-municipio?codigoMunicipio=&data=`
- `GET /calculadora/dados-abertos/dfe/grupos[?data=]`
- `GET /calculadora/dados-abertos/ator/grupos?data=&papel=`
- `GET /calculadora/dados-abertos/nomenclatura/{siglaDfe}/{cClassTrib}?data=`
- `GET /calculadora/dados-abertos/redutores-compra-governamental`
- `GET /calculadora/dados-abertos/transferencias-cbs`
- `GET /calculadora/dados-abertos/transferencias-ibs`
- `GET /calculadora/dados-abertos/versao`
- `GET /calculadora/observabilidade/erros?codigo=`
- `GET /calculadora/download/url?platform=`
- `GET /calculadora/xml/generate` e `GET /calculadora/xml/validate` (catálogos Java)
- `POST /calculadora/xml/validate?tipo=&subtipo=` (validação XSD grupo/nota)
- `POST /calculadora/xml/generate?tipo=` (grupo tributário XML dos sete documentos)
- `GET /versao/status`
- `GET /health`, `/openapi.json`, `/swagger` e `/redoc`

Os cálculos reproduzem as somas, deduções e vigências de
`BaseCalculoService.java`. O segundo pacote adiciona a base unificada NF-e/NFC-e
e o terceiro adiciona a base unificada NFS-e, conforme abaixo. Ainda não incluem
apuração final de IBS/CBS/IS, XML ou dados abertos completos.
Os testes reutilizam vetores dos testes de integração Java; a suíte Java não foi executada nesta entrega.

Exemplo de entrada CBS/IBS:

```json
{"anoFatoGerador":2026,"valorBem":"105.00","frete":"5.00"}
```

Resposta:

```json
{"baseCalculo":"110.00","nest_step":"Consulte as regras fiscais antes de utilizar a base; apuração de tributos ainda não portada."}
```

Valores monetários são strings decimais exatas (até 18 inteiros e 12 decimais).
Nos dois endpoints de mercadorias, omissão equivale a zero; nulo, negativo, notação exponencial, campos desconhecidos
e resultado negativo são rejeitados. Números JSON simples também são aceitos,
mas strings são necessárias para evitar perda de precisão no cliente.
Esta versão difere do contrato Java: retorna string monetária, usa HTTP 422
para validação de domínio e inclui `nest_step`, conforme a regra local da API.
Erros possuem `error.code`, `error.message` e `error.details`, sem stack.

## Segundo pacote: base unificada NF-e/NFC-e

`POST /calculadora/base-calculo/base-calculo-unificada` retorna `baseRG`, `baseIS`,
`baseSN`, `avisos` e `nest_step`, conforme `BaseCalculoUnificadaService.java` e
`ElementoBaseCalculo.java`. Exemplo flat:

```json
{"anoFatoGerador":2026,"tipoDocumento":55,"natureza":"BEM","vProd":"1000","vFrete":"50","vSeg":"20","vDesc":"40","vICMS":"180"}
```

As bases são `850.00`, `850.00` e `1030.00`, respectivamente, sem avisos.
Modelos aceitos: 55 e 65. Natureza aceita BEM/SERVICO e normaliza caixa e acentos.
O ano deve ser inteiro de 1 a 9999 (limite operacional Node). O catálogo Java
possui vigência apenas entre 2026 e 2033: fora disso as bases são zero e campos
não zero geram avisos. Não extrapolamos regras fiscais além do catálogo.

Diferenças intencionais entre endpoints: o **unificado** trata nulos como zero,
ignora componentes não aplicáveis com aviso e permite resultado negativo;
os anteriores continuam rejeitando nulos, campos fora de vigência e base negativa.
Todo componente deve ser não negativo, mesmo que seria ignorado no contexto.
A publicação unificada usa duas casas **HALF_EVEN**, uma única vez após somas exatas.
A ordem dos avisos é estável no Node e segue o catálogo, não a iteração do Set Java.

O módulo `src/domain/fiscal-decimal.js` centraliza parsing e publicação, mantendo
inalterada a saída exata dos endpoints anteriores. Não há novas dependências.
O contrato aceita até 18 inteiros e 12 decimais, diferente da precisão arbitrária
interna do BigDecimal Java; valores de maior precisão não são truncados: são rejeitados.
Avisos são registrados apenas por quantidade e tipo de cálculo, nunca com valores.

## Terceiro pacote: base unificada NFS-e

`POST /calculadora/base-calculo/base-calculo-unificada-nfse` retorna `baseRG`,
`baseSN`, `avisos`, `erros` e `nest_step`, conforme
`BaseCalculoUnificadaNfseService.java` e os enums de situação, opção do SN e
tipos de ajuste. Exemplo:

```json
{"anoFatoGerador":2026,"opSimpNac":3,"situacao":"salaoParceiro","regApIBSCBSSN":1,"vServ":"500","vDescIncond":"20","vISSQN":"15","vPIS":"0.65","vCOFINS":"3","documentos":[{"tpAjusteBC":"9","vAjusteAplic":"15"}]}
```

Retorna `baseRG` 461.35 e `baseSN` 465.00.

Diferenças de contrato desta operação, preservadas do Java:

- **Erros de negócio retornam em `erros` com HTTP 200** (EXXX-REGAP, E1534,
  LEIAUTE-XTP, EXXX-LOC-SN, E0436 e BASE-NEGATIVA); falhas estruturais usam 422.
- `vServ` e dedutores aceitam sinal negativo; valores de documentos e locação
  são não negativos. Nulo/omitido equivale a zero.
- MEI devolve bases nulas com aviso E1302; `baseSN` é nula para não optante,
  para optante sem `regApIBSCBSSN` e para MEI.
- Situação `locacao9903` exige o grupo `locacao` completo; o percentual de
  copropriedade é aplicado por multiplicação exata em unidades de 10^-24,
  arredondando só na publicação. Documentos são ignorados na locação, com aviso.
- Tipo 9 só deduz do SN em `salaoParceiro` com regime 1 ou 2; tipo 199 sem
  `xTpAjusteBC` gera erro e é excluído das somas; códigos desconhecidos viram aviso.

A vigência aplicada segue os testes Java: PIS/COFINS somente em 2026 e ISSQN até
2032; não extrapolamos regras além do catálogo. Logs registram apenas quantidade
e tipo (`calculation.business-errors`, `calculation.warnings`), nunca valores.

## Quarto pacote: pedágio por trechos

`POST /calculadora/pedagio` rateia CBS, IBS estadual e IBS municipal pelos
trechos geográficos, conforme `PedagioService.java` e
`ArredondamentoUtils.ratearValorFiscal`. Exemplo (vetor oficial Java):

```json
{"dataHoraEmissao":"2026-06-03T03:00:00-03:00","ufMunicipioOrigem":"AC","codigoMunicipioOrigem":1200013,"cst":"000","cClassTrib":"000002","baseCalculo":200,"trechos":[{"numero":1,"uf":"AC","municipio":1200013,"extensao":10},{"numero":2,"uf":"AC","municipio":1200054,"extensao":20},{"numero":3,"uf":"AL","municipio":2700102,"extensao":30},{"numero":4,"uf":"AL","municipio":2700201,"extensao":40}]}
```

Retorna quatro trechos com `cbs`, `ibsEstadual` e `ibsMunicipal` (alíquota,
alíquota efetiva em 4 casas e `tributoCalculado`) e o `total` por tributo
(`baseCalculo`, `valorApurado`, `valorDevido`, `valorTributo`).

Política numérica: a parcela exata é `base × alíquota × extensão ÷ extensão
total`, calculada em unidades de 10^-36; o total é a soma exata arredondada uma
vez (HALF_EVEN, 2 casas); cada parcela é truncada no centavo e os centavos
faltantes vão, um a um, às parcelas de maior resto (empate: menor número de
trecho). Valores saem como **números JSON**, como no Java, não strings.

Catálogos versionados em `src/data/`, extraídos das migrações Flyway:

- `localidades.js`: 28 UFs (inclui `EX`=99/exterior) e 5.571 municípios IBGE;
  município inexistente → 404 `MUNICIPIO_NAO_ENCONTRADO`; município fora da UF
  → 404 `MUNICIPIO_NAO_PERTENCE_UF`.
- `aliquotas-padrao.js`: `ALIQUOTA_REFERENCIA` efetiva após V0015/V0053 —
  somente 2026 (CBS 0,9%, IBS UF 0,1%, IBS Mun 0,0%); fora da vigência → 404
  `ALIQUOTA_NAO_ENCONTRADA`. `ALIQUOTA_PADRAO` está vazia, como no banco.

O cabeçalho `x-warning-dados-simulados: 1` (CASO_GERAL) é emitido quando a data
é a partir de 2027-01-01 e o cálculo é possível — hoje o catálogo rejeita essas
datas antes, então o aviso permanece preparado para vigências futuras.

## Quinto pacote: serviços de apoio NFS-e

Porta o `NfseService`/`IndicadorOperacaoRepository` Java sobre catálogos
versionados extraídos das migrações Flyway (`NBS`, `CLASSIF_NBS_INDOP_LC`,
`INDICADOR_OPERACAO_IBS_CBS`, `SITUACAO_TRIBUTARIA`, `CLASSIFICACAO_TRIBUTARIA`
e os enums `LocalFornecimento`/`LocalIncidencia`), sem banco de dados.

- `POST /calculadora/nfse/base-calculo`: `valorServico` menos
  `descontoIncondicional`, `vCalcReeRepRes`, `vCalcDedRedIBSCBS`, `iss`, `pis`
  e `cofins`. Ano mínimo 2026; PIS/COFINS não podem ser informados a partir de
  2027 nem ISS a partir de 2033 (422); base negativa é rejeitada (422).
- `POST /calculadora/nfse/indicador-operacao/validate`: retorna `valido`
  quando existe vínculo vigente em `CLASSIF_NBS_INDOP_LC` para NBS + cClassTrib
  + cIndOp na data; `cTribNac` (4 ou 6 dígitos) é opcional e filtra o código de
  tributação nacional formatado (`0101` → `1.01`, `010101` → `1.01.01`).
- `GET /calculadora/nfse/local-operacao`: local de fornecimento e de
  incidência do indicador na data; indicador inexistente/fora de vigência → 404.
- `GET /calculadora/nfse/indicador-operacao`: indicadores vigentes na data;
  `nbs` opcional filtra pelo vínculo e aplica o fallback Java para a lista
  geral quando não há vínculo; NBS inexistente → 404.
- `GET /calculadora/nfse/locais-fornecimento` e `locais-incidencia`: catálogos
  dos enums Java; `codigo` opcional seleciona um valor e código inválido → 422.
- `GET /calculadora/nfse/situacoes-classificacoes-tributarias`: CST/cClassTrib
  vigentes para o NBS na data; sem vínculo, aplica o fallback Java à
  classificação `000001`; NBS inexistente → 404.

Arrays (`indicador-operacao`, `locais-*`, `situacoes-classificacoes`) seguem o
contrato Java sem `nest_step`; objetos únicos (`base-calculo`, `validate`,
`local-operacao`) o incluem. O catálogo é injetado pela Factory em
`src/data/nfse-catalogo.js`, gerado por `scripts/gerar-catalogo-flyway.mjs` com
replay determinístico das migrações Flyway em SQLite embarcado.

## Sexto pacote: dados abertos de localidades e nomenclaturas

Subconjunto do `DadosAbertosService` Java, sem banco em runtime:

- `GET /calculadora/dados-abertos/ufs`: sigla, nome e código IBGE das UFs
  (`Cache-Control: public, max-age=3600`, como no Java);
- `GET /calculadora/dados-abertos/ufs/municipios?siglaUf=`: municípios da UF;
  UF desconhecida retorna lista vazia, como no Java;
- `GET /calculadora/dados-abertos/ncm?ncm=&data=`: hierarquia de descrições
  (capítulo/posição/subposição/item/subitem) e sinalização de tributação pelo
  Imposto Seletivo pelas alíquotas ad valorem/ad rem vigentes; NCM inexistente
  na data → 404; emite `x-warning-dados-simulados` quando tributado a partir
  de 2027-01-01;
- `GET /calculadora/dados-abertos/ncm/vigentes?data=`: NCMs completos (8
  dígitos) vigentes, ordenados, com cache público;
- `GET /calculadora/dados-abertos/nbs?nbs=&data=` e `/nbs/lista?data=`:
  hierarquia NBS (capítulo/posição/subposições/item) e lista vigente;
- `GET /calculadora/dados-abertos/nbs-aplicaveis?cClassTrib=&data=`: NBS
  vinculadas à classificação CBS/IBS vigente; nomenclatura sem `NBS` retorna
  vazio; sem vínculo registrado retorna todas as NBS; exceções vigentes são
  excluídas, como no Java.

A seleção hierárquica de alíquota reproduz a consulta Java: o vínculo usa o
prefixo do código consultado, exceções nos dois sentidos do prefixo eliminam o
vínculo e a alíquota do prefixo mais longo prevalece. O catálogo
`src/data/dados-abertos-catalogo.js` é gerado pelo mesmo
`scripts/gerar-catalogo-flyway.mjs` (NCM 15.162, NBS 1.237, vínculos
NBS_APLICAVEL 118 e alíquotas do banco de homologação).

## Sétimo pacote: situações e classificações tributárias

Consultas de CST e `cClassTrib` do `DadosAbertosService` Java, transcritas das
queries nativas de `TratamentoClassificacaoRepository`,
`TipoDfeClassificacaoRepository` e `SituacaoTributariaRepository`:

- `situacoes-tributarias/cbs-ibs` e `/is`: árvore CST → classificações,
  filtrável por `siglaDfe` em qualquer grafia (`nf-e `, `NFE`, `NF-e`); sigla
  desconhecida → 422 `SIGLA_DFE_NAO_ENCONTRADA`; IS fora de NF-e/NFC-e → `[]`;
  cache público de 1 hora;
- `situacoes-tributarias/imposto-seletivo`: lista plana `{id, codigo, descricao}`;
- `classificacoes-tributarias/cbs-ibs` e `/imposto-seletivo`: tratamento,
  créditos, crédito da operação antecedente e percentuais de redução por
  tributo; IS emite `x-warning-dados-simulados=1` a partir de 2027;
- `.../{cbs-ibs,is}/class-trib/{cClassTrib}`: detalhe (CBS/IBS inclui
  `tipoReceitaBrutaSimplesNacional`); inexistente → 404
  `CLASSIFICACAO_NAO_ENCONTRADA` com a mensagem Java;
- `.../{cbs-ibs,imposto-seletivo}/{cst}` e o legado `/{idSituacaoTributaria}`;
- `.../cbs-ibs/{siglaDfe}/{cClassTrib}`: validade para o DF-e e grupos exigidos;
  a classificação é buscada antes da sigla (404 precede 422), como no Java.

Cada consulta avalia exatamente as vigências da query original — por exemplo,
a árvore sem `siglaDfe` não filtra a vigência da classificação, e a lista CBS/IBS
não filtra a da situação. Peculiaridades Java preservadas: `dataAtualizacao` é
omitida nas consultas de IS (o Java lê um indicador inteiro nesse índice) e
booleanos primitivos são sempre publicados. A paridade foi verificada por um
oráculo diferencial que executa as queries Java extraídas dos repositórios sobre
o replay Flyway: **7.252 casos sem divergência**, incluindo ordem dos campos.

O roteamento de dados abertos fica em `src/http/dados-abertos-rotas.js` (rotas
estáticas e paramétricas, precedência de literais do Spring, segmentos Java
ainda não portados → 404). O catálogo `src/data/classificacoes-catalogo.js` é
gerado pelo mesmo script Flyway (classificações 202, situações 25, tratamentos
43, percentuais de redução 519, vínculos DF-e 419, tipos DF-e 18).

## Oitavo pacote: dados abertos auxiliares (fim do controller Java)

Completa o `DadosAbertosController` Java, via
`src/domain/dados-abertos-auxiliares.js` sobre os mesmos catálogos Flyway:

- `fundamentacoes-legais`: vínculos `FUNDAMENTACAO_CLASSIFICACAO` vigentes
  ordenados por cClassTrib, excluindo os do Imposto Seletivo;
- `aliquota-uniao`/`aliquota-uf`/`aliquota-municipio`: `ALIQUOTA_REFERENCIA`
  vigente (tributos 2, 3, 4) com LEFT JOIN da `ALIQUOTA_PADRAO` do ente —
  vazia na homologação, então `aliquotaPropria`/`formaAplicacao` são omitidos,
  como no `@JsonInclude(NON_NULL)` do Java; `codigoUf`/`codigoMunicipio`
  obrigatórios (422), não numérico (400) e sem referência (404);
- `dfe/grupos`: tipos vigentes por grupo vigente na ordem
  `GRDF_ID, TPDF_ID`, com flags SQLite convertidas a booleano;
- `ator/grupos`: atores por grupo na ordem `GRAT_ORDEM, ATOR_ORDEM`; `papel`
  opcional filtra por vínculo vigente em `ATOR_CLASSIFICACAO` (papel fora do
  enum → 400);
- `nomenclatura/{siglaDfe}/{cClassTrib}`: `SEM`, `NCM`, `NBS`, `MISTO` ou
  `EXCECAO_NCM`/`EXCECAO_NBS` das classificações especiais 200038/515001;
  classificação inexistente (404) precede sigla inválida (422), como no Java;
- `classificacoes-tributarias/nbs`: cClassTrib com vínculo vigente sem
  exceção mais classificações de serviço sem nenhum vínculo;
- `classificacoes-tributarias/nbs-aplicavel` e `ncm-aplicavel`: tabela-verdade
  A/E/S do Java — sem vínculo aplicável a qualquer código (NBS 9 dígitos,
  NCM 8); formato inválido → 422, inexistente → `valido: false` com 200;
- `classificacoes-tributarias/cbs-ibs/por-atores`: `fornecedor`, `adquirente`
  e `siglaDfe` opcionais; classificação sem vínculo vigente no papel admite
  qualquer ator, como no `ATCL_ID IS NULL` do Java;
- `redutores-compra-governamental`, `transferencias-cbs`: histórico completo;
  `transferencias-ibs`: os dois registros fixos do Java (0% em 2026, 100%
  a partir de 2027);
- `versao`: última linha de `VERSAO_BASE_DADO` + versão do app e ambiente
  (`local` é publicado como `online`, via `RTC_AMBIENTE`).

Grupos de DF-e, atores, validadores e cronogramas usam `Cache-Control:
public, max-age=3600`, como no Java. O oráculo diferencial (queries Java no
replay SQLite × serviço Node, 54 casos sobre 6 datas) convergiu sem
divergência e flagrou um defeito real de ordenação por grupo, já corrigido.

## Nono pacote: serviços operacionais

Porta o suporte operacional do Java em `src/domain/servicos-operacionais.js`,
sem acoplamento ao cálculo de tributos:

- `GET /calculadora/observabilidade/erros?codigo=` (`ErroService`): busca no
  catálogo versionado `src/data/catalogo-erros.js`, extraído dos enums
  `ProblemType` (REG/CAL e tipos sem código) e `CodigoValidacao` (VAL-001 a
  VAL-015 e VAL-000). Tipos de problema têm precedência sobre códigos de
  validação; código desconhecido ou ausente retorna 404;
- `GET /calculadora/download/url?platform=` (`DownloadService`): plataforma
  normalizada com trim/minúsculas; desconhecida retorna 404, conhecida sem
  URL configurada retorna 204 e configurada retorna `{ "downloadUrl" }`;
- `GET /versao/status` (`VersaoOfflineService`): comparação local × remota
  com prefixo SemVer `major.minor.patch` tolerante a sufixos, versão e data
  da base comparadas por igualdade exata; falha remota é absorvida com
  indicadores `false`, como no perfil offline do Java.

## Arquitetura e portabilidade

- `src/domain/`: regras determinísticas e estratégias por tipo de cálculo;
  aritmética inteira escalada com BigInt, sem ponto flutuante nas operações.
- `src/application/service-factory.js`: composição dos serviços via Factory.
- `src/http/`: contrato Fetch (`Request` → `Response`), validação de transporte,
  logs e OpenAPI gerado das mesmas definições dos serviços.
- `src/adapters/node.js`: HTTP Node e arquivos estáticos com verificação de caminho,
  bloqueio de arquivos ocultos e fallback SPA somente para navegação HTML.
- `api/index.js`: entrada Fetch para Vercel; configure as rotas `/calculadora/*`,
  `/health`, `/openapi.json`, `/swagger` e `/redoc` para essa função e sirva
  `public/` como saída estática. Habilite fallback SPA sem interceptar API.
- `src/adapters/worker.js`: entrada Cloudflare Workers com binding `ASSETS`
  apontando para `public/`. Configure o roteamento para que a API passe pelo Worker
  antes do fallback SPA dos assets. Use data de compatibilidade atual e habilite
  logs e traces no projeto Cloudflare ao provisioná-lo.

Os adaptadores Vercel/Workers foram exercitados em testes de contrato locais,
mas ainda não foram validados nos runtimes dos provedores nem publicados.
A configuração de hospedagem fica como etapa seguinte; não foi feito deploy.
Não há banco, persistência de cálculos, chamadas externas ou estado de usuário.
Novos serviços devem ser compostos pela Factory e não importar APIs do provedor.

## Segurança e operação

Rotas de cálculo são públicas, sem autenticação, nível de agente **público**,
e utilizáveis por humanos. Não há rotas privadas nem login nesta fatia.
Antes de exposição pública, configure HTTPS e proteção contra abuso no provedor.
Corpos JSON têm limite de 64 KiB. Logs JSON incluem request ID, início, conclusão,
status, código seguro de falha e duração, sem valores fiscais ou payloads.
O ID também é retornado no header `x-request-id`.
Swagger/ReDoc carregam seus componentes visuais de CDN com versões fixas;
`/openapi.json` e os cálculos não dependem dessa CDN.

```bash
npm --prefix backend run test:coverage
npm --prefix backend run build
```

Consulte `../REQUIREMENTS.md` para critérios de aceitação e limites.

## Escopo

- Exposição da lógica de cálculo do **Regime Regular** de IBS e CBS
  (LC 214/2025) via API HTTP;
- Validação de entrada, mensagens de erro seguras com código e detalhes
  (sem stack traces) e campo `nest_step` nas respostas;
- Documentação de API (OpenAPI/Swagger/Redoc) atualizada a cada ajuste;
- Logs estruturados para depuração e auditoria.

## Convenções

Siga os documentos do monorepo:
[CONVENCIONAL.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/CONVENCIONAL.md) ·
[CONTRIBUTING.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/CONTRIBUTING.md) ·
[GOVERNANCE.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/GOVERNANCE.md) ·
[SECURITY.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/SECURITY.md)

## Changelog

| Data | Versão | Descrição |
|---|---|---|
| 2026-12-24 | 0.13.0 | Observabilidade: estadoItem por categoria (CAL→FALHA_TECNICA, CAL-007→NAO_IMPLEMENTADO), REG-014/022 e fallbacks REG-023/024; RTC-043 validado |
| 2026-12-26 | 0.14.0 | Observabilidade: erros globais (VAL e negócio) em 422 com `errors[]` no leiaute ErroDetalhe e `type` apontando o catálogo; erros por item ganham `type`; RTC-045/046 validados |
| 2026-12-31 | 0.20.0 | Validações e indicadores do Java como testes diferenciais; 422 para DF-e não tratado e CAL-007; IS sem valor via afterMigrate; RTC-056 |
| 2026-12-31 | 0.19.0 | Paridade com o Java 1.8.0: catálogos V0078, regras de nominais/REG-014/IBSCBS/entes e gabaritos Java como testes diferenciais; RTC-055 |
| 2026-12-31 | 0.18.0 | Validação XML contra XSD grupo/nota dos oito documentos com parser e validador em JavaScript puro; RTC-053 |
| 2026-12-31 | 0.17.0 | Geração XML dos sete documentos com árvores JAXB geradas e paridade com os XMLs de referência do Java; RTC-051 |
| 2026-12-30 | 0.16.0 | Fragmento XML BPe normal via POST e Factory; grupos opcionais, proteção do transporte e testes RTC-049 |
| 2026-12-28 | 0.15.0 | Listagens de tipos de documento XML (`/calculadora/xml/generate|validate`) portadas do enum TipoDocumento Java; geração/validação XSD documentadas como pendentes; RTC-047 validado |
| 2026-12-24 | 0.12.0 | Observabilidade: códigos REG-008 a REG-038 parcial e CAL-001/003/010 com ponteiros por campo (campoDefault Java); correção do resolvedor ad valorem do IS; RTC-041 validado |
| 2026-12-07 | 0.11.0 | Apuração de tributos: POST /calculadora/regime-geral com pipeline CalculadoraService→MemoriaCalculoService, avaliador de expressões TRTR_* e decimal BigDecimal; RTC-032/033 validados |
| 2026-12-06 | 0.10.0 | Serviços operacionais: catálogo de erros REG/CAL/VAL, URL de download por plataforma e status de versão offline; RTC-030 validado |
| 2026-12-02 | 0.9.0 | Dados abertos auxiliares completam o controller Java (fundamentações, alíquota por ente, grupos DF-e/atores, nomenclatura, validadores NBS/NCM, por-atores, redutores, transferências e versão); RTC-028 validado |
| 2026-12-01 | 0.8.0 | Situações e classificações tributárias (CST/cClassTrib, validade por DF-e) com oráculo diferencial; rotas de dados abertos extraídas; RTC-025 e RTC-026 validados |
| 2026-11-30 | 0.7.0 | Dados abertos de localidades e nomenclaturas NCM/NBS; RTC-023 validado |
| 2026-11-29 | 0.6.0 | Serviços de apoio NFS-e (base simples, validador de indicador e consultas de catálogo Flyway); RTC-021 validado |
| 2026-11-29 | 0.5.0 | Pedágio por trechos com rateio de maior resto e catálogos IBGE/alíquota |
| 2026-11-29 | 0.4.0 | Base unificada NFS-e com Simples Nacional, documentos e locação 99.03 |
| 2026-11-27 | 0.3.0 | Base unificada NF-e/NFC-e com HALF_EVEN e avisos |
| 2026-11-27 | 0.1.0 | Inicialização do repositório |

![footer](https://capsule-render.vercel.app/api?type=waving&color=gradient&height=100&section=footer&animation=twinkling)
