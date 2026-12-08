import { describe, expect, it } from 'vitest';

import { localizeOwnSiteUrl } from '@/lib/localize-own-site-url';

describe('localizeOwnSiteUrl', () => {
  it('switches the language segment of own-site URLs', () => {
    expect(localizeOwnSiteUrl('https://cosbe.inc/ja', 'en')).toBe(
      'https://cosbe.inc/en'
    );
    expect(localizeOwnSiteUrl('https://cosbe.inc/en', 'ja')).toBe(
      'https://cosbe.inc/ja'
    );
    expect(
      localizeOwnSiteUrl('https://www.cosbe.inc/ja/contact?x=1#a', 'en')
    ).toBe('https://www.cosbe.inc/en/contact?x=1#a');
    expect(localizeOwnSiteUrl('https://cosbe.inc/ja/', 'en')).toBe(
      'https://cosbe.inc/en/'
    );
  });

  it('keeps URLs that already match the page language', () => {
    expect(localizeOwnSiteUrl('https://cosbe.inc/ja', 'ja')).toBe(
      'https://cosbe.inc/ja'
    );
  });

  it('leaves other hosts, other paths and bad input unchanged', () => {
    expect(localizeOwnSiteUrl('https://example.com/ja', 'en')).toBe(
      'https://example.com/ja'
    );
    expect(localizeOwnSiteUrl('https://cosbe.inc/jazz', 'en')).toBe(
      'https://cosbe.inc/jazz'
    );
    expect(localizeOwnSiteUrl('https://cosbe.inc', 'en')).toBe(
      'https://cosbe.inc'
    );
    expect(localizeOwnSiteUrl('not a url', 'en')).toBe('not a url');
    expect(localizeOwnSiteUrl('https://cosbe.inc/ja', 'fr')).toBe(
      'https://cosbe.inc/ja'
    );
  });
});
