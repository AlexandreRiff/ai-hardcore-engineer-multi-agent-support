export type MaskKind = 'card' | 'cvv' | 'cpf' | 'cnpj' | 'email' | 'phone' | 'bank_account';

export interface MaskResult {
  text: string;
  masked: MaskKind[];
  /** Algum número de 13 a 19 dígitos passou no Luhn: a resposta avisa para não enviar cartão. */
  cardWarning: boolean;
}

export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length > 0 && sum % 10 === 0;
}

interface Rule {
  kind: MaskKind;
  re: RegExp;
  replace: (match: string, ...groups: string[]) => string;
}

// Ordem importa: cartão antes de CNPJ/CPF/telefone, porque é a sequência mais longa.
const CARD = /\b(?:\d[ .-]?){12,18}\d\b/g;
const RULES: Rule[] = [
  { kind: 'cnpj', re: /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, replace: () => '[CNPJ]' },
  { kind: 'cpf', re: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, replace: () => '[CPF]' },
  { kind: 'email', re: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, replace: () => '[EMAIL]' },
  { kind: 'cvv', re: /\b(cvv|cvc|c[oó]digo de seguran[çc]a|security code)\b\s*:?\s*\d{3,4}\b/gi, replace: (_m, label: string) => `${label} [CVV]` },
  {
    kind: 'bank_account',
    re: /\b(ag[eê]ncia|agency|conta(?: corrente)?|account)\b\s*(?:n[ºo°.]?\s*)?:?\s*\d[\d.-]{2,14}\d\b/gi,
    replace: (_m, label: string) => `${label} [BANK_ACCOUNT]`,
  },
  {
    kind: 'phone',
    re: /(?:\+?55\s?)?(?:\(?\b\d{2}\)?\s?)?\b9?\d{4}[\s-]?\d{4}\b/g,
    replace: () => '[PHONE]',
  },
];

/**
 * Mascara dados sensíveis antes de LLM, log e debug. Toda sequência de 13 a 19 dígitos vira
 * BIN + 4 finais (PCI DSS 3.4.1), passe ou não no Luhn; o aviso só dispara quando passa.
 */
export function maskSensitive(input: string, opts: { keepPublicContacts?: boolean } = {}): MaskResult {
  const masked = new Set<MaskKind>();
  let cardWarning = false;
  let text = input.replace(CARD, (m) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) return m;
    const luhn = luhnValid(digits);
    if (!luhn && digits.length === 14 && /^\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}$/.test(m.trim())) {
      masked.add('cnpj');
      return '[CNPJ]';
    }
    if (!luhn && /^\+?55/.test(m.trim()) && digits.length <= 13) {
      masked.add('phone');
      return '[PHONE]';
    }
    masked.add('card');
    if (luhn) cardWarning = true;
    return `${digits.slice(0, 6)}******${digits.slice(-4)}`;
  });
  for (const rule of RULES) {
    if (opts.keepPublicContacts && (rule.kind === 'email' || rule.kind === 'phone')) continue;
    text = text.replace(rule.re, (...args) => {
      masked.add(rule.kind);
      return rule.replace(...(args as [string, ...string[]]));
    });
  }
  return { text, masked: [...masked], cardWarning };
}
