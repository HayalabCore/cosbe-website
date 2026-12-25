import 'server-only';

import OpenAI from 'openai';

const MAX_CHARS = 12_000;

function getClient(): OpenAI {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    throw new Error('OPENAI_API_KEY is not configured');
  }
  return new OpenAI({ apiKey: key });
}

function model(): string {
  return process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
}

/**
 * `max_completion_tokens` works on every chat model; newer models reject the
 * older `max_tokens`. Only the GPT-3.5 / GPT-4 families accept a custom
 * temperature, so it is opt-in: an unknown (newer) model gets the default.
 */
function modelParams(): {
  model: string;
  max_completion_tokens: number;
  temperature?: number;
} {
  const name = model();
  return {
    model: name,
    max_completion_tokens: 4096,
    ...(/^gpt-(3\.5|4)/i.test(name) ? { temperature: 0.3 } : {}),
  };
}

function assertLength(s: string, label: string) {
  if (s.length > MAX_CHARS) {
    throw new Error(
      `${label} exceeds maximum length (${MAX_CHARS} characters)`
    );
  }
}

/** Plain text → English. Empty input returns empty string. */
export async function translateToEnglish(text: string): Promise<string> {
  const t = text.trim();
  if (!t) return '';
  assertLength(t, 'Source text');

  const openai = getClient();
  const res = await openai.chat.completions.create({
    ...modelParams(),
    messages: [
      {
        role: 'system',
        content:
          'You are a professional translator. Translate the user message into clear, natural English. Output only the translation, with no quotes, labels, or explanation.',
      },
      { role: 'user', content: t },
    ],
  });
  const out = res.choices[0]?.message?.content?.trim() ?? '';
  // Callers overwrite the stored English with this, so never pass on a blank.
  if (!out) throw new Error('Empty translation response');
  return out;
}

/** Parallel strings (e.g. list items) → English, same length. */
export async function translateStringsToEnglish(
  items: string[]
): Promise<string[]> {
  if (items.length === 0) return [];
  const payload = JSON.stringify({ items });
  assertLength(payload, 'Source list');

  const openai = getClient();
  const res = await openai.chat.completions.create({
    ...modelParams(),
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'Translate each string in the "items" array to English. Return JSON only: {"items": string[]} with exactly the same array length as the input.',
      },
      { role: 'user', content: payload },
    ],
  });
  const raw = res.choices[0]?.message?.content?.trim() ?? '{}';
  let parsed: { items?: string[] };
  try {
    parsed = JSON.parse(raw) as { items?: string[] };
  } catch {
    throw new Error('Invalid translation response for list');
  }
  const out = parsed.items ?? [];
  if (out.length !== items.length) {
    while (out.length < items.length) out.push('');
    return out.slice(0, items.length);
  }
  return out;
}
