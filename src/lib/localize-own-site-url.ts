const OWN_HOSTS = new Set(['cosbe.inc', 'www.cosbe.inc']);

/**
 * A URL stored once but shown on both language pages (for example a case
 * study's client URL) can point at our own site. For those, swap the leading
 * `/ja` or `/en` segment for the page language. Any other URL is returned
 * unchanged.
 */
export function localizeOwnSiteUrl(url: string, locale: string): string {
  if (locale !== 'ja' && locale !== 'en') return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!OWN_HOSTS.has(parsed.hostname)) return url;

  const match = /^\/(ja|en)(\/|$)/.exec(parsed.pathname);
  if (!match || match[1] === locale) return url;

  const path = `/${locale}${parsed.pathname.slice(match[0].length - match[2].length)}`;
  return `${parsed.origin}${path}${parsed.search}${parsed.hash}`;
}
