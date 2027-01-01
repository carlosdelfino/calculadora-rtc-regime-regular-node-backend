/**
 * Gera o catálogo de dados de apoio NFS-e a partir das migrações Flyway do projeto Java.
 * Reproduz o estado do banco de testes executando B0001 e V00xx em um SQLite em
 * memória e exporta apenas as tabelas consultadas pelo serviço `nfse-apoio.js`.
 * Uso: node --experimental-sqlite scripts/gerar-catalogo-flyway.mjs <dir-flyway-sql>
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const RAIZ_FLYWAY = resolve(process.argv[2] ?? '../calculadora-rtc-regime-regular-java/flyway/sql');
const DESTINO = resolve('src/data/nfse-catalogo.js');

/**
 * Reexecuta as migrações na mesma ordem do Flyway e os dados do callback afterMigrate (IS sem valor).
 * As chaves estrangeiras são desligadas entre arquivos porque as migrações a religam
 * ao final; o Java valida a consistência em testes próprios, fora deste extrato.
 * @returns {DatabaseSync} Banco em memória com o estado final das migrações.
 */
function migrar() {
  const db = new DatabaseSync(':memory:');
  const arquivos = ['criacao', 'manutencao']
    .flatMap(dir => readdirSync(join(RAIZ_FLYWAY, dir)).map(f => join(RAIZ_FLYWAY, dir, f)))
    .filter(f => !/^(before|after)/.test(basename(f)))
    .sort();
  for (const arquivo of arquivos) {
    db.exec('PRAGMA foreign_keys=OFF');
    try {
      db.exec(readFileSync(arquivo, 'utf8'));
    } finally {
      db.exec('PRAGMA foreign_keys=OFF');
    }
  }
  // afterMigrate do Java anula AARE_VALOR/AADV_VALOR do IS (TBTO_ID=1): alíquotas ainda não definidas em lei.
  // Só os UPDATEs de dados são reaplicados; índices e verificações do callback não afetam o extrato.
  const apos = readFileSync(join(RAIZ_FLYWAY, 'criacao', 'afterMigrate.sql'), 'utf8');
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec(apos.slice(0, apos.indexOf('CREATE INDEX IF NOT EXISTS idx_ajuste_vigencia')));
  return db;
}

const linhas = (db, sql) => db.prepare(sql).all().map(row => Object.values(row));
const db = migrar();

const catalogo = {
  nbs: linhas(db, 'SELECT NBS_CD, NBS_INICIO_VIGENCIA, NBS_FIM_VIGENCIA FROM NBS ORDER BY NBS_CD'),
  indicadores: linhas(db, `SELECT IOIC_ID, IOIC_CD, IOIC_TIPO_OPERACAO, IOIC_CD_LOCAL_FORNECIMENTO_DFE,
    IOIC_CD_LOCAL_INCIDENCIA, IOIC_INICIO_VIGENCIA, IOIC_FIM_VIGENCIA FROM INDICADOR_OPERACAO_IBS_CBS ORDER BY IOIC_CD`),
  classifNbs: linhas(db, `SELECT CNIL_LSLC_CD, CNIL_NBS_CD, CNIL_IOIC_ID, CNIL_CLTR_ID,
    CNIL_INICIO_VIGENCIA, CNIL_FIM_VIGENCIA, CNIL_IN_PS_ONEROSA, CNIL_IN_ADQ_EXTERIOR FROM CLASSIF_NBS_INDOP_LC`),
  classificacoes: linhas(db, `SELECT CLTR_ID, CLTR_CD, CLTR_DESCRICAO, CLTR_SITR_ID,
    CLTR_INICIO_VIGENCIA, CLTR_FIM_VIGENCIA FROM CLASSIFICACAO_TRIBUTARIA ORDER BY CLTR_CD`),
  situacoes: linhas(db, `SELECT SITR_ID, SITR_CD, SITR_DESCRICAO,
    SITR_INICIO_VIGENCIA, SITR_FIM_VIGENCIA FROM SITUACAO_TRIBUTARIA ORDER BY SITR_CD`),
};

const cabecalho = descricao => `/**
 * ${descricao} extraído do Flyway SQL do projeto Java por
 * scripts/gerar-catalogo-flyway.mjs (B0001 + V0002..V0074, estado efetivo do
 * banco de testes). Regenere com: npm run catalogo:nfse
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */`;

const corpo = Object.entries(catalogo)
  .map(([nome, dados]) => `export const ${nome} = Object.freeze(${JSON.stringify(dados)});`)
  .join('\n\n');

writeFileSync(DESTINO, `${cabecalho('Catálogo de apoio NFS-e')}

${corpo}
`);
console.log('gerado', DESTINO, Object.fromEntries(Object.entries(catalogo).map(([k, v]) => [k, v.length])));

const catalogoDadosAbertos = {
  ufs: linhas(db, 'SELECT UF_CD, UF_SIGLA, UF_NOME FROM UF ORDER BY UF_SIGLA'),
  municipios: linhas(db, 'SELECT MUNI_CD, MUNI_UF_CD, MUNI_NOME FROM MUNICIPIO ORDER BY MUNI_CD'),
  nbsDescricoes: linhas(db, 'SELECT NBS_CD, NBS_DESCRICAO, NBS_INICIO_VIGENCIA, NBS_FIM_VIGENCIA FROM NBS ORDER BY NBS_CD'),
  ncms: linhas(db, 'SELECT NCM_CD, NCM_DESCRICAO, NCM_INICIO_VIGENCIA, NCM_FIM_VIGENCIA FROM NCM ORDER BY NCM_CD'),
  nbsAplicaveis: linhas(db, `SELECT NBSA_ID, NBSA_NBS_CD, NBSA_CLTR_ID,
    NBSA_INICIO_VIGENCIA, NBSA_FIM_VIGENCIA FROM NBS_APLICAVEL ORDER BY NBSA_ID`),
  excecoesNbsAplicavel: linhas(db, `SELECT ENBS_NBS_CD, ENBS_NBSA_ID,
    ENBS_INICIO_VIGENCIA, ENBS_FIM_VIGENCIA FROM EXCECAO_NBS_APLICAVEL`),
  classificacoesCbsIbs: linhas(db, `SELECT ct.CLTR_ID, ct.CLTR_CD, ct.CLTR_NOMENCLATURA,
    ct.CLTR_INICIO_VIGENCIA, ct.CLTR_FIM_VIGENCIA,
    st.SITR_INICIO_VIGENCIA, st.SITR_FIM_VIGENCIA,
    tst.TRST_INICIO_VIGENCIA, tst.TRST_FIM_VIGENCIA,
    tb.TBTO_INICIO_VIGENCIA, tb.TBTO_FIM_VIGENCIA
    FROM CLASSIFICACAO_TRIBUTARIA ct
    JOIN SITUACAO_TRIBUTARIA st ON ct.CLTR_SITR_ID = st.SITR_ID
    JOIN TRIBUTO_SITUACAO_TRIBUTARIA tst ON tst.TRST_SITR_ID = st.SITR_ID
    JOIN TRIBUTO tb ON tst.TRST_TBTO_ID = tb.TBTO_ID
    WHERE tb.TBTO_ID = 2 ORDER BY ct.CLTR_CD`),
  aliquotasAdValorem: linhas(db, `SELECT AADV_ID, AADV_VALOR, AADV_TBTO_ID,
    AADV_INICIO_VIGENCIA, AADV_FIM_VIGENCIA, AADV_CLTR_ID FROM ALIQUOTA_AD_VALOREM`),
  aliquotasAdValoremProduto: linhas(db, `SELECT AAVP_ID, AAVP_NCM_CD, AAVP_AADV_ID,
    AAVP_INICIO_VIGENCIA, AAVP_FIM_VIGENCIA FROM ALIQUOTA_AD_VALOREM_PRODUTO`),
  excecoesAdValoremProduto: linhas(db, `SELECT EAVP_NCM_CD, EAVP_AAVP_ID,
    EAVP_INICIO_VIGENCIA, EAVP_FIM_VIGENCIA FROM EXCECAO_AD_VALOREM_PRODUTO`),
  aliquotasAdRem: linhas(db, `SELECT a.AARE_ID, a.AARE_VALOR, u.UNMD_SIGLA, a.AARE_TBTO_ID,
    a.AARE_INICIO_VIGENCIA, a.AARE_FIM_VIGENCIA FROM ALIQUOTA_AD_REM a
    JOIN UNIDADE_MEDIDA u ON u.UNMD_ID = a.AARE_UNMD_ID`),
  aliquotasAdRemProduto: linhas(db, `SELECT AARP_ID, AARP_NCM_CD, AARP_AARE_ID,
    AARP_INICIO_VIGENCIA, AARP_FIM_VIGENCIA FROM ALIQUOTA_AD_REM_PRODUTO`),
  excecoesAdRemProduto: linhas(db, `SELECT EARP_NCM_CD, EARP_AARP_ID,
    EARP_INICIO_VIGENCIA, EARP_FIM_VIGENCIA FROM EXCECAO_AD_REM_PRODUTO`),
  aliquotasAdValoremServico: linhas(db, `SELECT AAVS_ID, AAVS_NBS_CD, AAVS_AADV_ID,
    AAVS_INICIO_VIGENCIA, AAVS_FIM_VIGENCIA FROM ALIQUOTA_AD_VALOREM_SERVICO`),
  excecoesAdValoremServico: linhas(db, `SELECT EAVS_NBS_CD, EAVS_AAVS_ID,
    EAVS_INICIO_VIGENCIA, EAVS_FIM_VIGENCIA FROM EXCECAO_AD_VALOREM_SERVICO`),
  ncmAplicaveis: linhas(db, `SELECT NCMA_ID, NCMA_NCM_CD, NCMA_CLTR_ID,
    NCMA_INICIO_VIGENCIA, NCMA_FIM_VIGENCIA FROM NCM_APLICAVEL ORDER BY NCMA_ID`),
  excecoesNcmAplicavel: linhas(db, `SELECT ENCM_NCM_CD, ENCM_NCMA_ID,
    ENCM_INICIO_VIGENCIA, ENCM_FIM_VIGENCIA FROM EXCECAO_NCM_APLICAVEL`),
  fundamentacoesClassificacao: linhas(db, `SELECT FDCL_CLTR_ID, FDCL_FDLG_ID,
    FDCL_INICIO_VIGENCIA, FDCL_FIM_VIGENCIA FROM FUNDAMENTACAO_CLASSIFICACAO ORDER BY FDCL_ID`),
  fundamentacoesLegais: linhas(db, `SELECT FDLG_ID, FDLG_TEXTO, FDLG_TEXTO_CURTO,
    FDLG_REFERENCIA_NORMATIVA FROM FUNDAMENTACAO_LEGAL ORDER BY FDLG_ID`),
  aliquotasReferencia: linhas(db, `SELECT ALRE_ID, ALRE_VALOR, ALRE_TBTO_ID,
    ALRE_INICIO_VIGENCIA, ALRE_FIM_VIGENCIA FROM ALIQUOTA_REFERENCIA ORDER BY ALRE_ID`),
  aliquotasPadrao: linhas(db, `SELECT ALPA_ALRE_ID, ALPA_VALOR, ALPA_MUNI_CD, ALPA_UF_CD,
    ALPA_FORMA_APLICACAO, ALPA_INICIO_VIGENCIA, ALPA_FIM_VIGENCIA FROM ALIQUOTA_PADRAO ORDER BY ALPA_ID`),
  gruposDfe: linhas(db, `SELECT GRDF_ID, GRDF_DESCRICAO, GRDF_INICIO_VIGENCIA, GRDF_FIM_VIGENCIA
    FROM GRUPO_DFE ORDER BY GRDF_ID`),
  tiposDfeCompletos: linhas(db, `SELECT TPDF_ID, TPDF_SIGLA, TPDF_DESCRICAO, TPDF_GRDF_ID, TPDF_TIPO,
    TPDF_B_POSSUI_TRATAMENTO_CALCULADORA, TPDF_B_PERMITE_NCM_ZERO,
    TPDF_INICIO_VIGENCIA, TPDF_FIM_VIGENCIA FROM TIPO_DFE ORDER BY TPDF_ID`),
  gruposAtor: linhas(db, `SELECT GRAT_ID, GRAT_DESCRICAO, GRAT_ORDEM,
    GRAT_INICIO_VIGENCIA, GRAT_FIM_VIGENCIA FROM GRUPO_ATOR ORDER BY GRAT_ORDEM`),
  atores: linhas(db, `SELECT ATOR_ID, ATOR_DESCRICAO, ATOR_GRAT_ID, ATOR_ORDEM,
    ATOR_INICIO_VIGENCIA, ATOR_FIM_VIGENCIA FROM ATOR ORDER BY ATOR_ORDEM`),
  atorClassificacao: linhas(db, `SELECT ATCL_CLTR_ID, ATCL_ATOR_ID, ATCL_IN_PAPEL,
    ATCL_INICIO_VIGENCIA, ATCL_FIM_VIGENCIA FROM ATOR_CLASSIFICACAO ORDER BY ATCL_ID`),
  redutoresCompraGovernamental: linhas(db, `SELECT RCGO_VALOR, RCGO_INICIO_VIGENCIA, RCGO_FIM_VIGENCIA
    FROM REDUTOR_COMPRA_GOVERNAMENTAL ORDER BY RCGO_INICIO_VIGENCIA`),
  transferenciasCbs: linhas(db, `SELECT TCEG_VALOR, TCEG_INICIO_VIGENCIA, TCEG_FIM_VIGENCIA
    FROM TRANSFERENCIA_CBS_ENTE_GOV ORDER BY TCEG_INICIO_VIGENCIA`),
  versaoBaseDados: linhas(db, `SELECT VRBD_ID, VRBD_DATA, VRBD_DESCRICAO, VRBD_VERSAO_BASE_DADO
    FROM VERSAO_BASE_DADO ORDER BY VRBD_ID`),
};

const corpoAbertos = Object.entries(catalogoDadosAbertos)
  .map(([nome, dados]) => `export const ${nome} = Object.freeze(${JSON.stringify(dados)});`)
  .join('\n\n');

const DESTINO_ABERTOS = resolve('src/data/dados-abertos-catalogo.js');
writeFileSync(DESTINO_ABERTOS, `${cabecalho('Catálogo de dados abertos (localidades e nomenclaturas NCM/NBS)')}

${corpoAbertos}
`);
console.log('gerado', DESTINO_ABERTOS, Object.fromEntries(Object.entries(catalogoDadosAbertos).map(([k, v]) => [k, v.length])));

/*
 * Tabelas brutas das consultas de situações/classificações tributárias. As
 * junções ficam no serviço para preservar a vigência avaliada por data, como
 * nas queries nativas do TratamentoClassificacaoRepository e do
 * TipoDfeClassificacaoRepository; a ordem por ID reproduz a ordem física.
 */
const catalogoClassificacoes = {
  situacoes: linhas(db, `SELECT SITR_ID, SITR_CD, SITR_DESCRICAO, SITR_INICIO_VIGENCIA, SITR_FIM_VIGENCIA,
    SITR_IND_GIBSCBS, SITR_IND_GRED, SITR_IND_GDIF FROM SITUACAO_TRIBUTARIA ORDER BY SITR_ID`),
  classificacoes: linhas(db, `SELECT CLTR_ID, CLTR_CD, CLTR_DESCRICAO, CLTR_SITR_ID, CLTR_TIPO_ALIQUOTA, CLTR_NOMENCLATURA,
    CLTR_IN_APROPRIACAO_CREDITOS_ADQUIRENTES_CBS, CLTR_IN_APROPRIACAO_CREDITOS_ADQUIRENTES_IBS,
    CLTR_IN_CREDITO_PRESUMIDO_FORNECEDOR, CLTR_IN_CREDITO_PRESUMIDO_ADQUIRENTE, CLTR_CREDITO_OPERACAO_ANTECEDENTE,
    CLTR_INICIO_VIGENCIA, CLTR_FIM_VIGENCIA, CLTR_IND_GCREDPRESOPER, CLTR_DATA_ATUALIZACAO, CLTR_TPRBSN
    FROM CLASSIFICACAO_TRIBUTARIA ORDER BY CLTR_ID`),
  tratamentosClassificacao: linhas(db, `SELECT TRCL_CLTR_ID, TRCL_TRTR_ID, TRCL_INICIO_VIGENCIA, TRCL_FIM_VIGENCIA
    FROM TRATAMENTO_CLASSIFICACAO ORDER BY TRCL_ID`),
  tratamentos: linhas(db, `SELECT TRTR_ID, TRTR_DESCRICAO, TRTR_IN_INCOMPATIVEL_COM_SUSPENSAO, TRTR_IN_EXIGE_GRUPO_DESONERACAO,
    TRTR_IN_POSSUI_PERCENTUAL_REDUCAO, TRTR_INICIO_VIGENCIA, TRTR_FIM_VIGENCIA FROM TRATAMENTO_TRIBUTARIO ORDER BY TRTR_ID`),
  tributosSituacao: linhas(db, `SELECT TRST_SITR_ID, TRST_TBTO_ID, TRST_INICIO_VIGENCIA, TRST_FIM_VIGENCIA
    FROM TRIBUTO_SITUACAO_TRIBUTARIA ORDER BY TRST_ID`),
  tributos: linhas(db, 'SELECT TBTO_ID, TBTO_SIGLA, TBTO_INICIO_VIGENCIA, TBTO_FIM_VIGENCIA FROM TRIBUTO ORDER BY TBTO_ID'),
  percentuaisReducao: linhas(db, `SELECT PERE_CLTR_ID, PERE_TBTO_ID, PERE_VALOR, PERE_INICIO_VIGENCIA, PERE_FIM_VIGENCIA
    FROM PERCENTUAL_REDUCAO ORDER BY PERE_ID`),
  tiposDfeClassificacao: linhas(db, `SELECT TDCL_CLTR_ID, TDCL_TPDF_ID, TDCL_INICIO_VIGENCIA, TDCL_FIM_VIGENCIA
    FROM TIPO_DFE_CLASSIFICACAO ORDER BY TDCL_ID`),
  tiposDfe: linhas(db, 'SELECT TPDF_ID, TPDF_SIGLA, TPDF_DESCRICAO, TPDF_TIPO FROM TIPO_DFE ORDER BY TPDF_ID'),
  atorClassificacao: linhas(db, `SELECT ATCL_CLTR_ID, ATCL_ATOR_ID, ATCL_IN_PAPEL,
    ATCL_INICIO_VIGENCIA, ATCL_FIM_VIGENCIA FROM ATOR_CLASSIFICACAO ORDER BY ATCL_ID`),
};

const DESTINO_CLASSIFICACOES = resolve('src/data/classificacoes-catalogo.js');
writeFileSync(DESTINO_CLASSIFICACOES, `${cabecalho('Catálogo de situações e classificações tributárias (dados abertos)')}

${Object.entries(catalogoClassificacoes).map(([nome, dados]) => `export const ${nome} = Object.freeze(${JSON.stringify(dados)});`).join('\n\n')}
`);
console.log('gerado', DESTINO_CLASSIFICACOES, Object.fromEntries(Object.entries(catalogoClassificacoes).map(([k, v]) => [k, v.length])));

/*
 * Tabelas do cálculo de tributos (POST /calculadora/regime-geral). O serviço
 * resolve vigências e expressões em tempo de execução, como os repositories do
 * Java; aqui vão as linhas brutas necessárias à resolução.
 */
const catalogoCalculo = {
  tratamentosCalculo: linhas(db, `SELECT TRTR_ID, TRTR_DESCRICAO,
    TRTR_IN_INCOMPATIVEL_COM_SUSPENSAO, TRTR_IN_EXIGE_GRUPO_DESONERACAO,
    TRTR_IN_POSSUI_PERCENTUAL_REDUCAO, TRTR_IN_POSSUI_AJUSTE, TRTR_IN_POSSUI_REDUTOR,
    TRTR_IN_POSSUI_MONOFASIA,
    TRTR_EXPRESSAO_ALIQUOTA, TRTR_EXPRESSAO_ALIQUOTA_EFETIVA, TRTR_EXPRESSAO_BASE_CALCULO,
    TRTR_EXPRESSAO_TRIBUTO_CALCULADO, TRTR_EXPRESSAO_TRIBUTO_DEVIDO,
    TRTR_EXPRESSAO_PERCENTUAL_DIFERIMENTO, TRTR_EXPRESSAO_VALOR_DIFERIMENTO,
    TRTR_INICIO_VIGENCIA, TRTR_FIM_VIGENCIA FROM TRATAMENTO_TRIBUTARIO ORDER BY TRTR_ID`),
  classificacoesCalculo: linhas(db, `SELECT CLTR_ID, CLTR_CD, CLTR_SITR_ID, CLTR_TIPO_ALIQUOTA,
    CLTR_NOMENCLATURA, CLTR_IND_GMONOPADRAO, CLTR_IND_GMONORETEN, CLTR_IND_GMONORET,
    CLTR_IND_GMONODIF, CLTR_IND_GESTORNOCRED, CLTR_MEMORIA_CALCULO,
    CLTR_INICIO_VIGENCIA, CLTR_FIM_VIGENCIA FROM CLASSIFICACAO_TRIBUTARIA ORDER BY CLTR_ID`),
};

const DESTINO_CALCULO = resolve('src/data/calculo-catalogo.js');
writeFileSync(DESTINO_CALCULO, `${cabecalho('Catálogo de cálculo de tributos (regime geral)')}

${Object.entries(catalogoCalculo).map(([nome, dados]) => `export const ${nome} = Object.freeze(${JSON.stringify(dados)});`).join('\n\n')}
`);
console.log('gerado', DESTINO_CALCULO, Object.fromEntries(Object.entries(catalogoCalculo).map(([k, v]) => [k, v.length])));
