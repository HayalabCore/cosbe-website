import { describe, expect, it } from 'vitest';
import { buildArticlePageMetadata } from './article-page-metadata';
import type { Article } from '@/types';

function article(over: Partial<Article>): Article {
  return {
    id: '1',
    title: 'タイトル',
    titleEn: 'Title',
    excerpt: '',
    blocks: [],
    ...over,
  } as unknown as Article;
}

describe('buildArticlePageMetadata', () => {
  it('always sets og and twitter title and description', () => {
    const m = buildArticlePageMetadata(
      article({ seo: { metaDescription: 'desc' } as Article['seo'] }),
      'ja'
    );
    expect(m.openGraph).toMatchObject({
      title: 'タイトル',
      description: 'desc',
    });
    expect(m.twitter).toMatchObject({ title: 'タイトル', description: 'desc' });
  });

  it('falls back to the first paragraph when there is no description', () => {
    const m = buildArticlePageMetadata(
      article({
        blocks: [{ id: 'b', type: 'paragraph', content: '<p>本文です</p>' }],
      } as Partial<Article>),
      'ja'
    );
    expect(m.description).toBe('本文です');
    expect(m.openGraph).toMatchObject({ description: '本文です' });
  });

  it('uses the featured image when there is no og image', () => {
    const m = buildArticlePageMetadata(
      article({ featuredImage: 'https://example.com/a.png' }),
      'ja'
    );
    expect((m.openGraph as { images?: string[] }).images).toEqual([
      'https://example.com/a.png',
    ]);
    expect((m.twitter as { card?: string }).card).toBe('summary_large_image');
  });

  it('prefers the og image over the featured image', () => {
    const m = buildArticlePageMetadata(
      article({
        featuredImage: 'https://example.com/a.png',
        seo: { ogImage: 'https://example.com/og.png' } as Article['seo'],
      }),
      'en'
    );
    expect((m.openGraph as { images?: string[] }).images).toEqual([
      'https://example.com/og.png',
    ]);
  });
});
