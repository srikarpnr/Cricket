// OpenRouter chat completions returning JSON. Every caller has a non-AI fallback, so this throws
// freely: no key, daily cap reached, timeout, HTTP error or unparseable output.
const API = 'https://openrouter.ai/api/v1/chat/completions';

let budgetDay = '';
const callsToday = new Map();

export class BudgetError extends Error {
  code = 'LLM_BUDGET';
}

// A hard daily ceiling per purpose (commentary, moderation, ask, summary), so a spike in one
// cannot drain the credit or starve another; above all, chat traffic cannot use up moderation.
function takeBudget(purpose) {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    callsToday.clear();
  }
  const used = callsToday.get(purpose) ?? 0;
  const cap = process.env.LLM_DAILY_CAP ? Number(process.env.LLM_DAILY_CAP) : 15000;
  if (used >= cap) return false;
  callsToday.set(purpose, used + 1);
  return true;
}

export async function chatJson(messages, { purpose = 'general', timeoutMs = 8000, maxTokens = 300, temperature = 0.3 } = {}) {
  if (!process.env.OPENROUTER_API_KEY) throw new Error('LLM is not configured');
  if (!takeBudget(purpose)) throw new BudgetError(`LLM daily cap reached for ${purpose}`);
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.LLM_MODEL || 'google/gemini-2.5-flash-lite',
      messages,
      response_format: { type: 'json_object' },
      temperature,
      max_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const content = (await res.json()).choices?.[0]?.message?.content ?? '';
  // Some models wrap JSON in a markdown fence even when asked for a JSON object.
  return JSON.parse(content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
}
