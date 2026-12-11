import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ProviderUnavailableError } from '../domain/errors.js';
import { OpenAiChatModel } from './openai-chat-model.js';

/** Troca os clientes do provedor por um fake que devolve as respostas em ordem. */
function withReplies(replies: Array<string | Error>) {
  const model = new OpenAiChatModel({ baseUrl: 'http://fake/v1', apiKey: 'x', model: 'fake', timeoutMs: 1000 });
  const calls: unknown[][] = [];
  const fake = {
    invoke: async (msgs: unknown[]) => {
      calls.push(msgs);
      const r = replies.shift();
      if (r instanceof Error) throw r;
      return { content: r, usage_metadata: { input_tokens: 10, output_tokens: 5 } };
    },
  };
  (model as unknown as { clients: Record<string, unknown> }).clients = { short: fake, long: fake };
  return { model, calls };
}

const req = { system: 's', user: 'u', schema: z.object({ route: z.enum(['a', 'b']) }), schemaName: 't' };

describe('OpenAiChatModel.structured', () => {
  it('refaz uma vez com o motivo quando a saída é inválida', async () => {
    const { model, calls } = withReplies(['{"route":"x"}', '{"route":"a"}']);
    const r = await model.structured(req);
    expect(r.value).toEqual({ route: 'a' });
    expect(r.usage.attempts).toBe(2);
    expect(JSON.stringify(calls[1])).toContain('previous output was invalid');
  });

  it('duas saídas inválidas devolvem null com o motivo', async () => {
    const { model } = withReplies(['não é json', '{"route":"z"}']);
    const r = await model.structured(req);
    expect(r.value).toBeNull();
    expect(r.error).toBeTruthy();
  });

  it('resposta cortada pelo limite de tokens é saída inválida: refaz e, se repetir, devolve null', async () => {
    const cut = () => new Error('Could not parse response content as the length limit was reached');
    const { model } = withReplies([cut(), cut()]);
    const r = await model.structured(req);
    expect(r.value).toBeNull();
    expect(r.usage.attempts).toBe(2);
    expect(r.error).toBe('output too long');
  });

  it('provedor fora vira ProviderUnavailableError', async () => {
    const { model } = withReplies([Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })]);
    await expect(model.structured(req)).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});
