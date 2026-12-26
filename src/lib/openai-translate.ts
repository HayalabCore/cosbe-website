import 'server-only';

import OpenAI from 'openai';
import { NAME_INSTRUCTIONS } from '@/ai/prompts/names';

const MAX_CHARS = 12_000;
/**
 * Room for MAX_CHARS of Japanese in English plus a reasoning model's hidden
 * tokens, which count too. The most gpt-4o-mini, the default, allows.
 */
const MAX_COMPLETION_TOKENS = 16_384;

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
    max_completion_tokens: MAX_COMPLETION_TOKENS,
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

/** The reply text, or an error when the model stopped before finishing. */
function completedText(res: OpenAI.Chat.ChatCompletion): string {
  const choice = res.choices[0];
  if (choice?.finish_reason !== 'stop') {
    throw new Error(
      `Incomplete translation response (${choice?.finish_reason ?? 'no reply'})`
    );
  }
  return choice.message.content?.trim() ?? '';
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
        content: `You are a professional translator. Translate the user message into clear, natural English. Output only the translation, with no quotes, labels, or explanation.\n${NAME_INSTRUCTIONS}`,
      },
      { role: 'user', content: t },
    ],
  });
  const out = completedText(res);
  // Callers overwrite the stored English with this, so never pass on a blank.
  if (!out) throw new Error('Empty translation response');
  return out;
}

function parseItems(raw: string): unknown {
  try {
    return (JSON.parse(raw) as { items?: unknown } | null)?.items;
  } catch {
    return undefined;
  }
}

/**
 * Parallel strings (e.g. list items) → English, in the same positions. Blank
 * items stay blank. Throws unless every other item got its own translation:
 * callers overwrite the stored English, so gaps or shifted lines must not pass.
 */
export async function translateStringsToEnglish(
  items: string[]
): Promise<string[]> {
  const source = items.filter((s) => s.trim());
  if (source.length === 0) return items.map(() => '');
  const payload = JSON.stringify({ items: source });
  assertLength(payload, 'Source list');

  const openai = getClient();
  const res = await openai.chat.completions.create({
    ...modelParams(),
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: `Translate each string in the "items" array to English. Return JSON only: {"items": string[]} with exactly the same array length as the input.\n${NAME_INSTRUCTIONS}`,
      },
      { role: 'user', content: payload },
    ],
  });
  const out = parseItems(completedText(res));
  if (
    !Array.isArray(out) ||
    out.length !== source.length ||
    !out.every((s): s is string => typeof s === 'string' && s.trim() !== '')
  ) {
    throw new Error('Invalid translation response for list');
  }
  let next = 0;
  return items.map((s) => (s.trim() ? out[next++] : ''));
}
