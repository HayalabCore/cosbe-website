'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { translateBlockEnAction } from '@/actions/block-translation';
import {
  blockToTranslatePayload,
  hasSameSource,
  type TranslateBlockResult,
} from '@/lib/block-translation-utils';
import type { ContentBlock } from '@/types';

/** Hands a finished translation to whoever owns the blocks. */
export type OnBlockTranslated = (
  source: ContentBlock,
  result: TranslateBlockResult
) => void;

/**
 * "Generate English" for one block. The result goes out with the block it was
 * made from, not as an updated block: other edits may have landed meanwhile.
 */
export function useGenerateEnglish(
  block: ContentBlock,
  onTranslated: OnBlockTranslated,
  onDone: () => void
) {
  const t = useTranslations('admin.blockLocale');
  const [generating, setGenerating] = useState(false);
  const latest = useRef(block);
  useLayoutEffect(() => {
    latest.current = block;
  }, [block]);

  async function generate() {
    const payload = blockToTranslatePayload(block);
    if (!payload || generating) return;
    setGenerating(true);
    try {
      const result = await translateBlockEnAction(payload);
      if (!hasSameSource(latest.current, block)) {
        alert(t('sourceChanged'));
        return;
      }
      onTranslated(block, result);
      onDone();
    } catch (e) {
      console.error(e);
      alert(t('translationFailed'));
    } finally {
      setGenerating(false);
    }
  }

  return { generating, generate };
}
