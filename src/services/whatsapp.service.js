import { AppError } from '../utils/AppError.js';

const API = 'https://graph.facebook.com/v27.0';
const WAIT = 30 * 1000;

// What Meta's error numbers mean for the shop.
const PROBLEMS = [
  [[0, 3, 10, 190, 200, 131005], 'WHATSAPP_KEY_WRONG', 'WhatsApp does not accept the access key. Please make a permanent key and check WHATSAPP_TOKEN on the server.'],
  [[33, 100], 'WHATSAPP_SETUP_WRONG', 'WhatsApp refused the request. Please check WHATSAPP_PHONE_ID and the message template.'],
  [[131030], 'WHATSAPP_TEST_NUMBER', 'This is still the WhatsApp test number. It can send only to numbers that are added in the Meta settings.'],
  [[132000, 132001, 132005, 132012, 132015, 132016], 'WHATSAPP_TEMPLATE_WRONG', 'The message template is missing, not approved, or different. Please check it in WhatsApp Manager.'],
  [[131042], 'WHATSAPP_NO_PAYMENT', 'The WhatsApp account has a payment problem. Please add a payment method in Meta Business settings.'],
  [[131026, 131021], 'WHATSAPP_NOT_POSSIBLE', 'WhatsApp could not send to this number. Check that the customer uses WhatsApp on it.'],
  [[4, 80007, 130429, 131048, 131056], 'WHATSAPP_BUSY', 'Too many WhatsApp messages at the moment. Please try again in a few minutes.'],
];

// Sends a PDF with an approved message template of the WhatsApp Business Platform (Cloud API).
export function whatsappService({ token, phoneId, template, language, logger }) {
  const isReady = Boolean(token && phoneId);

  async function post(path, options) {
    let response;
    let body;
    try {
      response = await fetch(`${API}/${phoneId}/${path}`, { method: 'POST', ...options,
        headers: { ...options.headers, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(WAIT) });
      body = await response.json();
    } catch (error) {
      logger.warn({ reason: error.name }, 'WhatsApp did not answer');
      throw new AppError(503, 'WHATSAPP_NO_ANSWER', 'WhatsApp did not answer, so the message may or may not be sent. Ask the customer before sending it again.');
    }
    if (response.ok) return body;
    const { code, error_subcode: subcode, error_data: data } = body?.error ?? {};
    logger.warn({ status: response.status, code, subcode, details: data?.details }, 'WhatsApp refused a message');
    const [, name, message] = PROBLEMS.find(([codes]) => codes.includes(code))
      ?? [null, 'WHATSAPP_FAILED', `WhatsApp refused the message (error ${code ?? response.status}). Please see the server log.`];
    throw new AppError(503, name, message);
  }

  async function upload(file, fileName) {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', 'application/pdf');
    form.append('file', new Blob([file], { type: 'application/pdf' }), fileName);
    return (await post('media', { body: form })).id;
  }

  return {
    isReady,
    // 'values' fill {{1}}, {{2}}, ... of the template.
    async sendPdf({ phone, file, fileName, values }) {
      if (!isReady) throw new AppError(503, 'WHATSAPP_NOT_SET_UP', 'Sending by WhatsApp is not set up yet. Add WHATSAPP_TOKEN and WHATSAPP_PHONE_ID on the server.');
      const id = await upload(file, fileName);
      const { messages } = await post('messages', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', to: `91${phone}`, type: 'template',
        template: { name: template, language: { code: language }, components: [
          { type: 'header', parameters: [{ type: 'document', document: { id, filename: fileName } }] },
          { type: 'body', parameters: values.map((text) => ({ type: 'text', text })) },
        ] },
      }) });
      return messages?.[0]?.id ?? null;
    },
  };
}
