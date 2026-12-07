import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

/**
 * Japanese-only page metadata from `<namespace>.meta` (title + description).
 * English pages return nothing and keep the site defaults.
 */
export async function jaPageMetadata(
  locale: string,
  namespace: string
): Promise<Metadata> {
  if (locale !== 'ja') return {};

  const t = await getTranslations({ locale, namespace: `${namespace}.meta` });
  const title = t('title');
  const description = t('description');

  return {
    title,
    description,
    openGraph: { title, description, locale: 'ja_JP' },
  };
}
