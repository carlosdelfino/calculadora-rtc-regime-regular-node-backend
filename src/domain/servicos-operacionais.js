/**
 * Serviços operacionais portados do projeto Java: catálogo de erros,
 * resolução de URL de download por plataforma e comparação de versões
 * local/remota do modo offline.
 * Reproduzem ErroService, DownloadService e VersaoOfflineService sem
 * dependência de transporte ou banco.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { ValidationError } from './validation-error.js';
import { errosRegCal, errosVal } from '../data/catalogo-erros.js';

/** Regex SEMVER_PATTERN do VersaoOfflineOutput Java. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)/;

/**
 * Resolve códigos de erro REG/CAL/VAL em descrições padronizadas, como o
 * ErroService Java: primeiro ProblemType (REG/CAL), depois CodigoValidacao
 * (VAL). Códigos desconhecidos resultam em ausência (404 na camada HTTP).
 */
export class ErroService {
  constructor({ catalogo = [...errosRegCal, ...errosVal] } = {}) {
    this.porCodigo = new Map(catalogo.map(([codigo, titulo, descricao]) => [codigo, { codigo, titulo, descricao }]));
  }

  /**
   * @param {string} [codigo] Código catalogado (ex.: REG-005, VAL-001).
   * @returns {object|undefined} {codigo, titulo, descricao} ou undefined.
   */
  buscarPorCodigo(codigo) {
    if (codigo == null) return undefined;
    return this.porCodigo.get(codigo);
  }
}

/**
 * Resolve a URL de download da aplicação offline para uma plataforma
 * configurada, como o DownloadService Java sobre application.download.platforms.
 * O mapa é injetado pela Factory a partir da configuração (env), mantendo
 * novas plataformas fora do código.
 */
export class DownloadService {
  /**
   * @param {object} [deps]
   * @param {Object<string, string>} [deps.plataformas] Nome → URL (vazio quando não configurado).
   */
  constructor({ plataformas = {} } = {}) {
    this.plataformas = plataformas;
  }

  /**
   * @param {string} [platform] Nome da plataforma (case-insensitive, trim).
   * @returns {{platform: string, downloadUrl: string|undefined}} Nome canônico e URL.
   * @throws {ValidationError} 404 quando a plataforma é ausente ou desconhecida,
   *   com a lista de disponíveis, como PlataformaDownloadNaoEncontradaException.
   */
  resolveDownloadUrl(platform) {
    const disponiveis = Object.keys(this.plataformas);
    if (platform == null || platform.trim() === '') {
      throw new ValidationError(`Plataforma de download '${platform}' não encontrada. Plataformas disponíveis: ${disponiveis}`, [], 404, 'NOT_FOUND');
    }
    const normalizado = platform.trim().toLowerCase();
    const canonico = disponiveis.find(nome => nome.toLowerCase() === normalizado);
    if (!canonico) {
      throw new ValidationError(`Plataforma de download '${platform}' não encontrada. Plataformas disponíveis: ${disponiveis}`, [], 404, 'NOT_FOUND');
    }
    return { platform: canonico, downloadUrl: this.plataformas[canonico] };
  }
}

/**
 * Compara as versões locais (aplicação + base versionada) com a instalação
 * online, como o VersaoOfflineService Java do perfil offline. Falhas da
 * consulta remota são absorvidas em campos nulos e indicadores falsos: o modo
 * offline não pode depender da disponibilidade da instalação online.
 */
export class VersaoOfflineService {
  /**
   * @param {object} [deps]
   * @param {string} [deps.versaoApp] Versão local da aplicação.
   * @param {function(): object} [deps.versaoLocal] Produz {versaoDb, dataVersaoDb} da base local.
   * @param {function(string): Promise<object>} [deps.consultarRemota] Busca o VersaoOutput remoto; injetável em testes.
   */
  constructor({ versaoApp = '0.0.0', versaoLocal = () => ({}), consultarRemota = null } = {}) {
    this.versaoApp = versaoApp;
    this.versaoLocal = versaoLocal;
    this.consultarRemota = consultarRemota;
  }

  /**
   * @returns {Promise<object>} Comparativo com os campos do VersaoOfflineOutput Java.
   */
  async verificarVersao() {
    let remota = null;
    try {
      remota = this.consultarRemota ? await this.consultarRemota() : null;
    } catch {
      remota = null; // RestClientException absorvida no Java.
    }
    const local = { versaoApp: this.versaoApp, ...this.versaoLocal() };
    const extrairSemver = versao => SEMVER.exec(versao ?? '')?.[0] ?? null;
    const semverLocal = extrairSemver(local.versaoApp);
    const semverRemota = extrairSemver(remota?.versaoApp);
    return {
      aplicacaoAtualizada: semverLocal !== null && semverLocal === semverRemota,
      dbAtualizada: local.versaoDb != null && local.versaoDb === remota?.versaoDb,
      dataDbAtualizada: local.dataVersaoDb != null && local.dataVersaoDb === remota?.dataVersaoDb,
      versaoAplicacaoLocal: local.versaoApp,
      versaoAplicacaoRemota: remota?.versaoApp ?? null,
      versaoDbLocal: local.versaoDb ?? null,
      versaoDbRemota: remota?.versaoDb ?? null,
      dataDbLocal: local.dataVersaoDb ?? null,
      dataDbRemota: remota?.dataVersaoDb ?? null,
    };
  }
}

/**
 * Catálogo de tipos de documento fiscal XML, port do enum TipoDocumento Java.
 * Flags geracao/validacao replicam as listas do XMLController; a serialização
 * JAXB e a validação XSD permanecem pendentes de porte.
 */
const TIPOS_DOCUMENTO_XML = [
  { nome: 'NFe', mnemonico: 'nfe', versaoNotaTecnica: 'v1.36', geracao: true, validacao: true },
  { nome: 'NFCe', mnemonico: 'nfce', versaoNotaTecnica: 'v1.36', geracao: true, validacao: true },
  { nome: 'NFSe', mnemonico: 'nfse', versaoNotaTecnica: 'v1.01.03 - NT004', geracao: false, validacao: true },
  { nome: 'CTe', mnemonico: 'cte', versaoNotaTecnica: 'v1.14a', geracao: true, validacao: true },
  { nome: 'CTe Simplificado', mnemonico: 'cte-simplificado', versaoNotaTecnica: 'v1.14a', geracao: true, validacao: true },
  { nome: 'BPe', mnemonico: 'bpe', versaoNotaTecnica: 'v1.14a', geracao: true, validacao: true },
  { nome: 'BPeTM', mnemonico: 'bpe-tm', versaoNotaTecnica: 'v1.14a', geracao: true, validacao: true },
  { nome: 'NF3E', mnemonico: 'nf3e', versaoNotaTecnica: 'v1.14a', geracao: true, validacao: true },
];

/**
 * Lista os tipos de documento XML por operação, como getDocumentosGeracao e
 * getDocumentosValidacao do XMLController Java (TipoDocumentoDTO: nome,
 * mnemonico e versaoNotaTecnica).
 */
export class TiposXmlService {
  /** @returns {Array<{nome:string,mnemonico:string,versaoNotaTecnica:string}>} Tipos com geração suportada. */
  listarGeracao() {
    return TIPOS_DOCUMENTO_XML.filter(t => t.geracao).map(({ geracao, validacao, ...dto }) => dto);
  }

  /** @returns {Array<{nome:string,mnemonico:string,versaoNotaTecnica:string}>} Tipos com validação suportada. */
  listarValidacao() {
    return TIPOS_DOCUMENTO_XML.filter(t => t.validacao).map(({ geracao, validacao, ...dto }) => dto);
  }
}
