// OpenRouter chat completions returning JSON. Every caller has a non-AI fallback, so this throws
// freely: no key, daily cap reached, timeout, HTTP error or unparseable output.
const API = 'https://openrouter.ai/api/v1/chat/completions';

let budgetDay = '';
let callsToday = 0;
// Moderation keeps this share of the daily cap for itself, so commentary and Ask traffic can
// never leave chat without its safety check.
const MODERATION_RESERVE = 0.2;

export class BudgetError extends Error {
  code = 'LLM_BUDGET';
}

// One hard daily ceiling on all AI calls, so a traffic spike or a bug cannot drain the credit.
export function takeBudget(purpose) {
  if (!purpose) throw new Error('Every AI call needs a purpose');
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    callsToday = 0;
  }
  const cap = process.env.LLM_DAILY_CAP ? Number(process.env.LLM_DAILY_CAP) : 15000;
  const limit = purpose === 'moderation' ? cap : Math.floor(cap * (1 - MODERATION_RESERVE));
  if (callsToday >= limit) return false;
  callsToday += 1;
  return true;
}

export async function chatJson(messages, { purpose, timeoutMs = 8000, maxTokens = 300, temperature = 0.3 } = {}) {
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
