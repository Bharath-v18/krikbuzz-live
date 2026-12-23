// Run after putting your key in .env: npm run check-llm
import { config } from '../server/src/config.js';

const { apiKey, baseUrl, model, reasoningEffort } = config.llm;
if (!apiKey) { console.error('LLM_API_KEY is empty. Add it to .env'); process.exit(1); }
const res = await fetch(`${baseUrl}/chat/completions`, {
  method: 'POST',
  headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
  body: JSON.stringify({ model, max_tokens: 2000, ...(reasoningEffort && { reasoning_effort: reasoningEffort }), messages: [{ role: 'user', content: 'Reply with the single word: ready' }] }),
});
console.log(model, res.status, (await res.text()).slice(0, 600));
process.exit(res.ok ? 0 : 1);
