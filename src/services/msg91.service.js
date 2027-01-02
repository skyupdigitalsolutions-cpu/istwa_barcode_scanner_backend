import { AppError } from '../utils/AppError.js';

const API = 'https://control.msg91.com/api/v5/whatsapp';
const WAIT = 30 * 1000;
const isLocal = (link) => ['localhost', '127.0.0.1'].includes(new URL(link).hostname);
const withCountry = (number) => (number.length === 10 ? `91${number}` : number);

// Sends a PDF with an approved WhatsApp template through MSG91. MSG91 fetches the PDF from a secret link.
export function msg91Service({ authkey, number, namespace, template, language, appOrigin, logger }) {
  const sender = withCountry(number.replace(/\D/g, ''));

  // MSG91 can answer 200 and still refuse, with the reason as a text in "data", "errors" or "message".
  function reasonOf(body) {
    const reason = [body?.data, body?.errors, body?.message].find((value) => value && JSON.stringify(value).length > 2) ?? '';
    return (typeof reason === 'string' ? reason : JSON.stringify(reason)).replaceAll(authkey, '***').slice(0, 200);
  }

  async function call(path, options, noAnswer) {
    let response;
    let body;
    try {
      response = await fetch(`${API}${path}`, { ...options, signal: AbortSignal.timeout(WAIT),
        headers: { authkey, accept: 'application/json', 'content-type': 'application/json' } });
      body = await response.json();
    } catch (error) {
      logger.warn({ reason: error.name }, 'MSG91 did not answer');
      throw new AppError(503, 'WHATSAPP_NO_ANSWER', noAnswer);
    }
    const isRefused = !response.ok || body?.hasError === true || body?.success === false
      || ['error', 'fail'].includes(body?.status) || body?.type === 'error';
    if (!isRefused) return body;
    const reason = reasonOf(body);
    logger.warn({ status: response.status, reason }, 'MSG91 refused a request');
    if ([401, 403, 418].includes(response.status) || /auth ?key|unauthori[sz]ed|whitelist/i.test(reason)) {
      throw new AppError(503, 'WHATSAPP_KEY_WRONG', 'MSG91 does not accept the key. Check MSG91_AUTHKEY on the server, and turn off IP security for this key in MSG91.');
    }
    throw new AppError(503, 'WHATSAPP_FAILED', `MSG91 refused the message${reason ? `: ${reason}` : '. Please see the WhatsApp logs in MSG91.'}`);
  }

  return {
    isReady: true,
    // Runs when the server starts. Checks the key and the template; a problem is only written to the log.
    async connect() {
      if (isLocal(appOrigin)) logger.warn('MSG91 cannot fetch invoices from this computer. WhatsApp works only on the live server.');
      try {
        const query = new URLSearchParams({ template_name: template, template_language: language });
        const { data } = await call(`/get-template-client/${sender}?${query}`, { method: 'GET' }, 'MSG91 did not answer. Start the server again in a few minutes.');
        const found = Array.isArray(data) ? data.filter((item) => (item.name ?? item.template_name) === template) : null;
        if (found?.length === 0) return logger.warn(`MSG91 accepts the key, but the template "${template}" (${language}) was not found for ${sender}.`);
        const status = found?.flatMap((item) => item.languages ?? [item]).find((item) => (item.language ?? language) === language)?.status;
        if (status && !/approved/i.test(status)) return logger.warn(`MSG91 accepts the key, but the template "${template}" is not approved yet (${status}).`);
        return logger.info({ number: sender, template }, 'WhatsApp is connected through MSG91');
      } catch (error) {
        return logger.error(`WhatsApp is not connected. ${error.message}`);
      }
    },
    // 'values' fill {{1}}, {{2}}, ... of the template.
    async sendPdf({ phone, fileName, values, getLink }) {
      const link = await getLink();
      if (isLocal(link)) throw new AppError(503, 'WHATSAPP_LOCAL', 'WhatsApp works only on the live website, because MSG91 has to fetch the invoice from there.');
      const body = Object.fromEntries(values.map((value, index) => [`body_${index + 1}`, { type: 'text', value }]));
      const answer = await call('/whatsapp-outbound-message/bulk/', { method: 'POST', body: JSON.stringify({
        integrated_number: sender, content_type: 'template',
        payload: { messaging_product: 'whatsapp', type: 'template', template: {
          name: template, language: { code: language, policy: 'deterministic' }, namespace: namespace ?? null,
          to_and_components: [{ to: [`91${phone}`], components: { header_1: { type: 'document', value: link, filename: fileName }, ...body } }],
        } },
      }) }, 'MSG91 did not answer, so the message may or may not be sent. Check the WhatsApp logs in MSG91 before sending it again.');
      return answer.request_id ?? null;
    },
  };
}
