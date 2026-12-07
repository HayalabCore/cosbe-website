import type { Metadata } from 'next';
import { Poppins } from 'next/font/google';
import { getLocale } from 'next-intl/server';
import './globals.css';

const poppins = Poppins({
  variable: '--font-poppins',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://cosbe.inc'),
  alternates: {
    // Relative to the current path, so every page canonicalizes to its own
    // non-www URL (https://cosbe.inc/ja, /ja/company, and so on).
    canonical: './',
  },
  title: {
    default: 'CosBE - AI Transformation Consulting',
    template: '%s | CosBE',
  },
  description:
    'CosBE provides AI transformation consulting services to help businesses leverage cutting-edge AI technology for growth and innovation.',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Rendered on the server so view-source and crawlers see the page language.
  // LocaleHtmlLang keeps it in sync on client-side language switches.
  const locale = await getLocale();

  return (
    <html lang={locale} suppressHydrationWarning>
      <body className={`${poppins.variable} font-sans antialiased bg-white`}>
        {children}
      </body>
    </html>
  );
}
