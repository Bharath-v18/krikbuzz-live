// Minimal client for any OpenAI-compatible endpoint (Groq, Gemini, OpenRouter...).
// Every caller has a non-LLM fallback, so this returns null instead of throwing.
export function createLlm({ apiKey, baseUrl, model, reasoningEffort }, fetchImpl = fetch) {
  let pausedUntil = 0;
  return {
    get available() { return Boolean(apiKey) && Date.now() >= pausedUntil; },
    async complete(system, user, { timeoutMs = 5000, temperature = 0.2 } = {}) {
      if (!this.available) return null;
      try {
        const res = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, temperature, max_tokens: 2000, ...(reasoningEffort && { reasoning_effort: reasoningEffort }), messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === 429) {
          pausedUntil = Date.now() + (Number(res.headers.get('retry-after')) || 30) * 1000;
          return null;
        }
        if (!res.ok) { console.error('llm:', res.status); return null; }
        const data = await res.json();
        return data.choices?.[0]?.message?.content?.trim() || null;
      } catch (e) {
        console.error('llm:', e.message);
        return null;
      }
    },
  };
}

const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100 };

export const numbersIn = (text) => [
  ...(text.match(/\d+(\.\d+)?/g) || []).map(Number),
  ...(text.toLowerCase().match(/[a-z]+/g) || []).filter((w) => Object.hasOwn(WORDS, w)).map((w) => WORDS[w]),
];

// True only if every number in `text` also appears in the source data.
export function numbersAreGrounded(text, source) {
  const known = new Set(numbersIn(JSON.stringify(source)));
  return numbersIn(text).every((n) => known.has(n));
}
