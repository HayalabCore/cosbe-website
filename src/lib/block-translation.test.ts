import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentBlock } from '@/types';

const translateToEnglish = vi.fn();
const translateStringsToEnglish = vi.fn();
vi.mock('@/lib/openai-translate', () => ({
  translateToEnglish: (...a: unknown[]) => translateToEnglish(...a),
  translateStringsToEnglish: (...a: unknown[]) =>
    translateStringsToEnglish(...a),
}));

import { translateBlocksWithConcurrency } from './block-translation-server';
import {
  hasSameSource,
  mergeTranslations,
  type BlockTranslation,
} from './block-translation-utils';

const heading: ContentBlock = {
  id: 'h',
  type: 'heading',
  level: 2,
  content: '見出し',
  contentEn: 'Old heading',
};
const list: ContentBlock = {
  id: 'l',
  type: 'list',
  listType: 'bullet',
  items: ['一', '二'],
  itemsEn: ['Old one', 'Old two'],
};

describe('translateBlocksWithConcurrency', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => log.mockClear());

  it('returns results by block and logs the reason for each failure', async () => {
    const reason = new Error('quota');
    translateToEnglish.mockResolvedValue('Heading');
    translateStringsToEnglish.mockRejectedValue(reason);
    await expect(
      translateBlocksWithConcurrency([heading, list])
    ).resolves.toEqual({
      results: [
        { blockId: 'h', result: { type: 'heading', contentEn: 'Heading' } },
      ],
      errors: [{ blockId: 'l', message: 'quota' }],
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), reason);
  });
});

describe('mergeTranslations', () => {
  const results: BlockTranslation[] = [
    { blockId: 'h', result: { type: 'heading', contentEn: 'Heading' } },
    { blockId: 'l', result: { type: 'list', itemsEn: ['One', 'Two'] } },
  ];

  it('fills in the English and leaves other blocks as they are now', () => {
    const added: ContentBlock = { id: 'x', type: 'divider' };
    expect(
      mergeTranslations([added, list, heading], [heading, list], results)
    ).toEqual([
      added,
      { ...list, itemsEn: ['One', 'Two'] },
      { ...heading, contentEn: 'Heading' },
    ]);
  });

  it('keeps a block whose Japanese changed after it was sent', () => {
    const edited: ContentBlock = {
      ...list,
      items: ['二'],
      itemsEn: ['Old two'],
    };
    expect(
      mergeTranslations([heading, edited], [heading, list], results)
    ).toEqual([{ ...heading, contentEn: 'Heading' }, edited]);
  });

  it('does not bring back a block removed in the meantime', () => {
    expect(mergeTranslations([], [heading, list], results)).toEqual([]);
  });

  it('ignores formatting-only changes to a paragraph', () => {
    const p: ContentBlock = {
      id: 'p',
      type: 'paragraph',
      content: '<p>文</p>',
    };
    expect(
      hasSameSource({ ...p, content: '<p><strong>文</strong></p>' }, p)
    ).toBe(true);
    const long = { ...p, content: '<p>今日は天気です</p>' };
    expect(
      hasSameSource(
        { ...p, content: '<p>今日は<strong>天気</strong>です</p>' },
        long
      )
    ).toBe(true);
    expect(hasSameSource({ ...p, content: '<p>別の文</p>' }, p)).toBe(false);
  });
});
