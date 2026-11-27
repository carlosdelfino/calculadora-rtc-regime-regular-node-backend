/**
 * Fornece a entrada Fetch para Vercel Functions.
 * Reutiliza as mesmas rotas sem iniciar um servidor persistente.
 * Author: Carlos Delfino
 * Email: consultoria@carlosdelfino.eti.br
 * WhatsApp: +55 (85) 98520-5490
 */
import { createApplication } from '../src/http/application.js';

export default createApplication();
