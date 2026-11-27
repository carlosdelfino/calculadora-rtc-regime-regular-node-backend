/**
 * Inicializa o servidor HTTP local da calculadora.
 * Mantém o processo persistente separado das entradas serverless.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { createNodeServer } from './adapters/node.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
createNodeServer().listen(port, host, () => {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), source: 'index:listen', level: 'info', event: 'server.started', port, host }));
});
