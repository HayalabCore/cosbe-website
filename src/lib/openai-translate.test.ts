import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.fn();
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create } };
  },
}));

import {
  translateStringsToEnglish,
  translateToEnglish,
} from './openai-translate';

function reply(content: string) {
  create.mockResolvedValue({ choices: [{ message: { content } }] });
}

describe('openai-translate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(['gpt-6-luna', 'gpt-5.4-mini', 'o3-mini', 'gpt-7'])(
    'sends %s only parameters that newer models accept',
    async (model) => {
      vi.stubEnv('OPENAI_MODEL', model);
      reply('Hello');
      await translateToEnglish('こんにちは');
      const params = create.mock.calls[0][0];
      expect(params).toMatchObject({ model, max_completion_tokens: 4096 });
      expect(params).not.toHaveProperty('max_tokens');
      expect(params).not.toHaveProperty('temperature');
    }
  );

  it.each(['gpt-4o-mini', 'gpt-4.1'])(
    'keeps the low temperature for %s',
    async (model) => {
      vi.stubEnv('OPENAI_MODEL', model);
      reply('{"items":["Hello"]}');
      await translateStringsToEnglish(['こんにちは']);
      expect(create.mock.calls[0][0]).toMatchObject({ temperature: 0.3 });
    }
  );

  it('fails instead of returning an empty translation', async () => {
    reply('');
    await expect(translateToEnglish('こんにちは')).rejects.toThrow(
      'Empty translation response'
    );
  });
});
