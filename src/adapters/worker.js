/**
 * Adapta a aplicação ao handler Fetch de Cloudflare Workers.
 * Injeta o binding de assets sem importar APIs do provedor no domínio.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { createApplication } from '../http/application.js';

export default {
  fetch(request, env) {
    return createApplication({ assets: env.ASSETS }).fetch(request);
  },
};
