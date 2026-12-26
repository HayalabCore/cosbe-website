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

function reply(content: string | null, finish_reason = 'stop') {
  create.mockResolvedValue({
    choices: [{ finish_reason, message: { content } }],
  });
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
      expect(params).toMatchObject({ model });
      expect(params.max_completion_tokens).toBeGreaterThan(0);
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

  it('tells the model how to write the CEO’s name', async () => {
    reply('Kenjiro Momi');
    await translateToEnglish('茂見憲治郎');
    reply('{"items":["Kenjiro Momi"]}');
    await translateStringsToEnglish(['茂見憲治郎']);
    for (const [params] of create.mock.calls) {
      expect(params.messages[0].content).toContain(
        'Founder & CEO Kenjiro Momi'
      );
    }
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('fails instead of returning an empty translation', async () => {
    reply('');
    await expect(translateToEnglish('こんにちは')).rejects.toThrow(
      'Empty translation response'
    );
  });

  it('fails instead of returning a translation that was cut off', async () => {
    reply('The first half of the', 'length');
    await expect(translateToEnglish('長い文章')).rejects.toThrow(
      'Incomplete translation response (length)'
    );
    reply('{"items":["One"]}', 'length');
    await expect(translateStringsToEnglish(['一'])).rejects.toThrow(
      'Incomplete translation response (length)'
    );
  });

  it.each([
    ['no content', null],
    ['invalid JSON', 'One, Two, Three'],
    ['JSON null', 'null'],
    ['no items', '{}'],
    ['items under another key', '{"translations":["One","Two","Three"]}'],
    ['items that are not a list', '{"items":"One"}'],
    ['two items merged into one', '{"items":["One and two","Three"]}'],
    ['an extra item', '{"items":["One","Two","Three","Four"]}'],
    ['a blank item', '{"items":["One"," ","Three"]}'],
    ['a null item', '{"items":["One",null,"Three"]}'],
  ])('fails when a list comes back with %s', async (_, content) => {
    reply(content);
    await expect(translateStringsToEnglish(['一', '二', '三'])).rejects.toThrow(
      'Invalid translation response for list'
    );
  });

  it('keeps blank source items blank and in place', async () => {
    reply('{"items":["One","Three"]}');
    await expect(
      translateStringsToEnglish(['一', '', '三', ' '])
    ).resolves.toEqual(['One', '', 'Three', '']);
    expect(create.mock.calls[0][0].messages[1].content).toBe(
      '{"items":["一","三"]}'
    );
  });

  it('does not call OpenAI when every item is blank', async () => {
    await expect(translateStringsToEnglish(['', ' '])).resolves.toEqual([
      '',
      '',
    ]);
    expect(create).not.toHaveBeenCalled();
  });
});
