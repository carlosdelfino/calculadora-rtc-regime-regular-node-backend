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

const corpo = Object.entries(catalogo)
  .map(([nome, dados]) => `export const ${nome} = Object.freeze(${JSON.stringify(dados)});`)
  .join('\n\n');

writeFileSync(DESTINO, `/**
 * Catálogo de apoio NFS-e extraído do Flyway SQL do projeto Java por
 * scripts/gerar-catalogo-flyway.mjs (B0001 + V0002..V0074, estado efetivo do
 * banco de testes). Regenere com: npm run catalogo:nfse
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */

${corpo}
`);
console.log('gerado', DESTINO, Object.fromEntries(Object.entries(catalogo).map(([k, v]) => [k, v.length])));
