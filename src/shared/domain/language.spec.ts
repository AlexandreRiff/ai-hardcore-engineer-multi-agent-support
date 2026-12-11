import { describe, expect, it } from 'vitest';
import { detectLanguage } from './language.js';

describe('detectLanguage', () => {
  it.each([
    ["What's the difference between the Get Clássica and the Get Smart?", 'en'],
    ['How does receivables advance (antecipação) work with Getnet?', 'en'],
    ['Can I sell through WhatsApp using the Payment Link?', 'en'],
    ['qnd cai o dinheiro das vendas de ontem?', 'pt'],
    ['a maquineta n conecta', 'pt'],
    ['getnet muito boa', 'pt'],
    ['oi', 'pt'],
  ])('%s → %s', (msg, lang) => expect(detectLanguage(msg)).toBe(lang));
});
