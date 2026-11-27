/**
 * Adapta HTTP Node e arquivos públicos ao contrato Fetch.
 * Isola APIs de filesystem para manter o domínio portável a runtimes edge.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createApplication } from '../http/application.js';

const mimeTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

/**
 * Cria o adaptador de leitura da pasta pública.
 * Restringe caminhos e links simbólicos à raiz para não entregar arquivos privados.
 * @param {string} [directory] Caminho absoluto da pasta de artefatos públicos.
 * @returns {{fetch: function(Request): Promise<Response>}} Leitor Fetch com fallback HTML.
 */
export function createFileAssets(directory = fileURLToPath(new URL('../../public', import.meta.url))) {
  return {
    async fetch(request) {
      let path;
      try { path = decodeURIComponent(new URL(request.url).pathname); }
      catch { return new Response(null, { status: 404 }); }
      if (path.includes('\0') || path.split('/').some(segment => segment.startsWith('.'))) return new Response(null, { status: 404 });
      const root = resolve(directory);
      const candidate = resolve(root, `.${path === '/' ? '/index.html' : path}`);
      if (!candidate.startsWith(root + sep)) return new Response(null, { status: 404 });
      async function open(file) {
        try {
          const actual = await realpath(file);
          if (!actual.startsWith(root + sep) || !(await stat(actual)).isFile()) return null;
          return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(actual)), { headers: { 'content-type': mimeTypes[extname(actual)] || 'application/octet-stream' } });
        } catch (error) {
          if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
          throw error;
        }
      }
      return await open(candidate) || (!extname(path) && request.headers.get('accept')?.includes('text/html') ? await open(resolve(root, 'index.html')) : null) || new Response(null, { status: 404 });
    },
  };
}

/**
 * Compõe o servidor Node sem começar a escutar uma porta.
 * Permite testar transporte real com logger e assets substituíveis.
 * @param {object} [options] Colaboradores aceitos por createApplication.
 * @returns {import('node:http').Server} Servidor a iniciar e encerrar pelo chamador.
 */
export function createNodeServer(options = {}) {
  const application = createApplication({ assets: createFileAssets(), ...options });
  return createServer(async (incoming, outgoing) => {
    try {
      const request = new Request(new URL(incoming.url, 'http://localhost'), {
        method: incoming.method,
        headers: incoming.headers,
        ...(!['GET', 'HEAD'].includes(incoming.method) ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
      });
      const response = await application.fetch(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
      else outgoing.end();
    } catch {
      if (!outgoing.headersSent) {
        outgoing.writeHead(500, { 'content-type': 'application/json' });
        outgoing.end(JSON.stringify({ error: { code: 'TRANSPORT_ERROR', message: 'Falha no transporte HTTP.', details: [] }, nest_step: 'Tente novamente.' }));
      } else outgoing.destroy();
    }
  });
}
