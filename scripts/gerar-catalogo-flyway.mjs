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
 * Reexecuta as migrações na mesma ordem do Flyway, sem os callbacks before/afterMigrate.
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
    AADV_INICIO_VIGENCIA, AADV_FIM_VIGENCIA FROM ALIQUOTA_AD_VALOREM`),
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
};

const corpoAbertos = Object.entries(catalogoDadosAbertos)
  .map(([nome, dados]) => `export const ${nome} = Object.freeze(${JSON.stringify(dados)});`)
  .join('\n\n');

const DESTINO_ABERTOS = resolve('src/data/dados-abertos-catalogo.js');
writeFileSync(DESTINO_ABERTOS, `${cabecalho('Catálogo de dados abertos (localidades e nomenclaturas NCM/NBS)')}

${corpoAbertos}
`);
console.log('gerado', DESTINO_ABERTOS, Object.fromEntries(Object.entries(catalogoDadosAbertos).map(([k, v]) => [k, v.length])));
