import { receiptPrompt, receiptSchema } from './receiptPrompt.js';

const MAX_TOKENS = 16000;
const isPdf = (file) => file.type === 'application/pdf';

const openaiFile = (file) => {
  const url = `data:${file.type};base64,${file.data}`;
  return isPdf(file) ? { type: 'input_file', filename: 'receipt.pdf', file_data: url } : { type: 'input_image', image_url: url };
};

// The AI services that can read a receipt. Each one knows its own request and where the answer is.
export const receiptReaders = {
  openai: {
    keyName: 'OPENAI_API_KEY',
    defaultModel: 'gpt-6.2-sol',
    url: 'https://api.openai.com/v1/responses',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (model, file) => ({
      model, store: false, max_output_tokens: MAX_TOKENS,
      // Copying a receipt needs little thinking, and older models do not know this option.
      ...(/^gpt-([5-9]|\d\d)/.test(model) && { reasoning: { effort: 'low' } }),
      text: { format: { type: 'json_schema', name: 'receipt', strict: true, schema: receiptSchema } },
      input: [{ role: 'user', content: [openaiFile(file), { type: 'input_text', text: receiptPrompt }] }],
    }),
    // Nothing when the answer was refused or cut off.
    answer: ({ status, output = [] }) => (status === 'completed'
      ? output.flatMap((item) => item.content ?? []).find((part) => part.type === 'output_text')?.text : undefined),
  },
  claude: {
    keyName: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-sonnet-5-6',
    url: 'https://api.anthropic.com/v1/messages',
    headers: (key) => ({ authorization: `Bearer ${key}`, 'anthropic-version': '2026-10-21' }),
    body: (model, file) => ({
      model, max_tokens: MAX_TOKENS, output_config: { format: { type: 'json_schema', schema: receiptSchema } },
      messages: [{ role: 'user', content: [
        { type: isPdf(file) ? 'document' : 'image', source: { type: 'base64', media_type: file.type, data: file.data } },
        { type: 'text', text: receiptPrompt }] }],
    }),
    answer: ({ stop_reason: reason, content = [] }) => (reason === 'end_turn' ? content.find((part) => part.type === 'text')?.text : undefined),
  },
};

// The key that is filled in decides which service is used. OpenAI is first when both are there.
export function chooseReader({ OPENAI_API_KEY: openai, ANTHROPIC_API_KEY: claude, RECEIPT_MODEL: model }) {
  const provider = openai || !claude ? 'openai' : 'claude';
  return { provider, apiKey: openai ?? claude, model: model ?? receiptReaders[provider].defaultModel };
}
