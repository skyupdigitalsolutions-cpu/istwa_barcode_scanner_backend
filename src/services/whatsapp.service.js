import { AppError } from '../utils/AppError.js';

const API = 'https://graph.facebook.com/v27.0';
const WAIT = 30 * 1000;
const JSON_TYPE = { 'content-type': 'application/json' };
const NO_START = 'WhatsApp did not answer. Start the server again in a few minutes.';

// What Meta's error numbers mean for the shop.
const PROBLEMS = [
  [[0, 3, 10, 190, 200, 131005], 'WHATSAPP_KEY_WRONG', 'WhatsApp does not accept the access key. Please make a permanent key and check WHATSAPP_TOKEN on the server.'],
  [[33, 100], 'WHATSAPP_SETUP_WRONG', 'WhatsApp refused the request. Please check WHATSAPP_PHONE_ID and the message template.'],
  [[131030], 'WHATSAPP_TEST_NUMBER', 'This is still the WhatsApp test number. It can send only to numbers that are added in the Meta settings.'],
  [[132000, 132001, 132005, 132012, 132015, 132016], 'WHATSAPP_TEMPLATE_WRONG', 'The message template is missing, not approved, or different. Please check it in WhatsApp Manager.'],
  [[131042], 'WHATSAPP_NO_PAYMENT', 'The WhatsApp account has a payment problem. Please add a payment method in Meta Business settings.'],
  [[131026, 131021], 'WHATSAPP_NOT_POSSIBLE', 'WhatsApp could not send to this number. Check that the customer uses WhatsApp on it.'],
  [[133005, 133008, 133009], 'WHATSAPP_PIN_WRONG', 'This PIN is wrong. WHATSAPP_PIN must be the two-step PIN that was set for this number before.'],
  [[133006, 133010], 'WHATSAPP_NOT_REGISTERED', 'This number is not ready. Verify it in WhatsApp Manager, then add WHATSAPP_PIN and start the server again.'],
  [[133016], 'WHATSAPP_TOO_MANY_TRIES', 'This number was connected too many times. Meta allows it again after 72 hours.'],
  [[4, 80007, 130429, 131048, 131056], 'WHATSAPP_BUSY', 'Too many WhatsApp messages at the moment. Please try again in a few minutes.'],
];

// Sends a PDF with an approved message template of the WhatsApp Business Platform (Cloud API).
export function whatsappService({ token, phoneId, pin, template, language, logger }) {
  const isReady = Boolean(token && phoneId);

  const NO_ANSWER = 'WhatsApp did not answer, so the message may or may not be sent. Ask the customer before sending it again.';

  async function call(path, { noAnswer = NO_ANSWER, ...options } = {}) {
    let response;
    let body;
    try {
      response = await fetch(`${API}/${phoneId}${path}`, {
        method: 'POST', ...options,
        headers: { ...options.headers, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(WAIT) });
      body = await response.json();
    } catch (error) {
      logger.warn({ reason: error.name }, 'WhatsApp did not answer');
      throw new AppError(503, 'WHATSAPP_NO_ANSWER', noAnswer);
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
    return (await call('/media', { body: form })).id;
  }

  const notSetUp = () => new AppError(503, 'WHATSAPP_NOT_SET_UP', 'Sending by WhatsApp is not set up yet. Add MSG91_AUTHKEY and MSG91_WHATSAPP_NUMBER on the server.');

  return {
    isReady,
    // Runs when the server starts. Meta lets a new number send only after it was registered with a PIN,
    // and that is not possible on Meta's own pages. A problem is written to the log and never stops the server.
    async connect() {
      if (!isReady) return logger.info('WhatsApp is not set up: MSG91_AUTHKEY or MSG91_WHATSAPP_NUMBER is empty');
      try {
        const { status, display_phone_number: number, verified_name: name } = await call('?fields=status,display_phone_number,verified_name', { method: 'GET', noAnswer: NO_START });
        if (status === 'CONNECTED') return logger.info({ number, name }, 'WhatsApp is connected');
        if (!pin) return logger.warn({ number, status }, 'The WhatsApp number is not connected yet. Add WHATSAPP_PIN with 6 digits of your choice and start the server again.');
        if (!/^\d{6}$/.test(pin)) return logger.error('WhatsApp is not connected. WHATSAPP_PIN must have exactly 6 digits.');
        await call('/register', { headers: JSON_TYPE, body: JSON.stringify({ messaging_product: 'whatsapp', pin }), noAnswer: NO_START });
        return logger.info({ number, name }, 'The WhatsApp number is now connected');
      } catch (error) {
        return logger.error(`WhatsApp is not connected. ${error.message}`);
      }
    },
    // 'values' fill {{1}}, {{2}}, ... of the template.
    async sendPdf({ phone, fileName, values, getFile }) {
      if (!isReady) throw notSetUp();
      const id = await upload(await getFile(), fileName);
      const { messages } = await call('/messages', { headers: JSON_TYPE, body: JSON.stringify({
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
