const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const NUMBER_RE = /\d+(?:[.,:/]\d+)*/g;
const URL_RE = /https?:\/\/[^\s)"'<>]+/g;

export interface CompositionInput {
  facts: string[];
  prose: string[];
  urls: string[];
  /** Texto da mensagem do usuário: números citados por ele podem voltar na resposta. */
  message: string;
}

export interface CompositionCheck {
  ok: boolean;
  missingFacts: string[];
  newNumbers: string[];
  newUrls: string[];
}

/**
 * Validação da Personality: todo `fact` aparece literal; todo número e URL da saída existe na entrada.
 * Impede que a voz da marca mude valor, data ou link.
 */
export function checkComposition(output: string, input: CompositionInput): CompositionCheck {
  const out = squash(output);
  const missingFacts = input.facts.filter((f) => !out.includes(squash(f)));
  const source = squash([...input.facts, ...input.prose, ...input.urls, input.message].join(' '));
  const sourceNumbers = new Set((source.match(NUMBER_RE) ?? []).flatMap(splitNumber));
  const newNumbers = (output.match(NUMBER_RE) ?? []).filter((n) => !splitNumber(n).every((p) => sourceNumbers.has(p)));
  const urls = output.match(URL_RE) ?? [];
  const newUrls = urls.map((u) => u.replace(/[.,;]+$/, '')).filter((u) => !source.includes(u.toLowerCase()));
  return { ok: missingFacts.length === 0 && newNumbers.length === 0 && newUrls.length === 0, missingFacts, newNumbers, newUrls };
}

// "08/12/2026" e "320,50" valem se as partes existem na entrada (datas e valores reformatados no texto).
function splitNumber(n: string): string[] {
  return [n, ...n.split(/[.,:/]/)].filter(Boolean);
}

const sentenceKey = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\s.!?;:,]+/g, ' ')
    .trim();

const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);

/**
 * Remove frases repetidas no texto escrito pelo LLM (abertura, corpo e fechamento), inclusive frase que repete
 * um `fact`. Os `facts` nunca são alterados: o valor é do código.
 */
export function removeRepeatedSentences(parts: { opening: string; body: string; closing: string }, facts: string[]) {
  const seen = new Set(facts.flatMap(sentencesOf).map(sentenceKey));
  const keep = (text: string): string =>
    sentencesOf(text)
      .filter((sentence) => {
        const key = sentenceKey(sentence);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .join(' ');
  const opening = keep(parts.opening);
  const body = keep(parts.body);
  const closing = keep(parts.closing);
  // A abertura que só parafraseia uma frase do corpo sai (passos parecidos dentro do corpo são legítimos e ficam).
  const paraphrase = sentencesOf(body).some((sentence) => overlap(opening, sentence) >= 0.6);
  return { opening: paraphrase ? '' : opening, body, closing };
}

const contentWords = (s: string): Set<string> =>
  new Set(
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3),
  );

/** Coeficiente de sobreposição: palavras em comum sobre o tamanho da frase menor. */
function overlap(a: string, b: string): number {
  const wa = contentWords(a);
  const wb = contentWords(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size);
}
