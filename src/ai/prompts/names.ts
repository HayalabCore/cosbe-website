/**
 * English names a translation model cannot work out from the Japanese: left
 * alone it reads 茂見 as "Shigemi". Used by every Japanese → English prompt.
 */
export const NAME_INSTRUCTIONS = [
  '茂見 憲治郎 is Founder & CEO Kenjiro Momi of CosBE.',
  'Always write the name as "Kenjiro Momi" and the surname alone (茂見, 茂見氏, 茂見さん) as "Momi", never as Shigemi or any other reading.',
  'Give the title only where the Japanese gives one, and mention Momi only where the Japanese does.',
].join(' ');
