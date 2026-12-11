import type { Language } from './agent-result.js';

// Palavras funcionais (artigos, preposições, pronomes, auxiliares): detecção de idioma, não de intenção.
const PT = new Set(
  'o a os as um uma de do da dos das no na nos nas em por para com sem que não nao é e meu minha minhas meus você voce vocês voces qual quais quando como onde porque pra pro tem ter está esta estou isso essa esse eu ele ela muito mais já ja ou se seu sua sao são foi vai posso preciso quero qnd vc vcs oi olá ola obrigado tá ta'.split(' '),
);
const EN = new Set(
  'the a an of to in on for with without that not is are was were be my your you what which when how where why do does did can could will would should i it this these those there their from by at or if have has had me we our please hi hello thanks'.split(' '),
);

/** Detecta pt ou en pela contagem de palavras funcionais; empate fica com pt (mercado do lojista). */
export function detectLanguage(text: string): Language {
  const words = text.toLowerCase().normalize('NFC').match(/[\p{L}']+/gu) ?? [];
  let pt = 0;
  let en = 0;
  for (const w of words) {
    if (PT.has(w)) pt++;
    if (EN.has(w)) en++;
  }
  if (en > pt) return 'en';
  if (pt > en) return 'pt';
  return /\b(the|what|how|my|is)\b/i.test(text) ? 'en' : 'pt';
}
