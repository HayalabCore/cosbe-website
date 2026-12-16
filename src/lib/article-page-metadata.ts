import type { Metadata } from 'next';
import type { Article } from '@/types';
import {
  resolveArticleExcerpt,
  resolveArticleTitle,
  resolveBlocksForLocale,
} from '@/lib/article-locale';
import { generateExcerpt, imageSrcOrFallback } from '@/lib/article-utils';

export function buildArticlePageMetadata(
  article: Article,
  locale: string
): Metadata {
  const title = article.seo?.metaTitle || resolveArticleTitle(article, locale);
  const description =
    article.seo?.metaDescription?.trim() ||
    resolveArticleExcerpt(article, locale) ||
    article.excerpt?.trim() ||
    generateExcerpt(resolveBlocksForLocale(article.blocks ?? [], locale)) ||
    undefined;

  const image = imageSrcOrFallback(
    article.seo?.ogImage || article.featuredImage,
    ''
  );
  const images = image ? [image] : undefined;

  return {
    title,
    description,
    // A page-level openGraph replaces the layout's instead of merging, so
    // type, siteName and locale are repeated here. Always set it: without an
    // openGraph object Next emits no og: or twitter: tags at all.
    openGraph: {
      title,
      description,
      type: 'article',
      siteName: 'CosBE',
      locale: locale === 'ja' ? 'ja_JP' : 'en_US',
      images,
    },
    twitter: {
      card: images ? 'summary_large_image' : 'summary',
      title,
      description,
      images,
    },
  };
}
