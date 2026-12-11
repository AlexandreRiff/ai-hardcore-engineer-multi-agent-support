import { HumanMessage } from '@langchain/core/messages';
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { tool } from '@langchain/core/tools';
import { ChatOpenAI } from '@langchain/openai';
import { z } from 'zod';
import type {
  ChatModelPort,
  StructuredRequest,
  StructuredResult,
  ToolCall,
  ToolSpec,
} from '../application/chat-model.port.js';
import type { LlmUsage } from '../domain/agent-result.js';
import { ProviderUnavailableError } from '../domain/errors.js';

const PROVIDER_STATUS = new Set([404, 408, 429, 500, 502, 503, 504]);

/** Mensagens de sistema e do usuário montadas pelo template do LangChain; o texto entra como valor, sem ser reinterpretado. */
const CHAT_PROMPT = ChatPromptTemplate.fromMessages([
  ['system', '{system}'],
  ['human', '{user}'],
]);

/** Provedor fora: status HTTP de indisponibilidade ou erro de conexão em qualquer ponto da cadeia de `cause`. */
export function isProviderDown(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 6 && e; i++) {
    const any = e as { status?: number; code?: string; name?: string; message?: string; cause?: unknown };
    if (typeof any.status === 'number' && PROVIDER_STATUS.has(any.status)) return true;
    if (any.code && /ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|UND_ERR/.test(any.code)) return true;
    if (any.name && /APIConnection|Timeout|Abort/.test(any.name)) return true;
    if (any.message && /fetch failed|ECONNREFUSED|Connection error|timed out/i.test(any.message)) return true;
    e = any.cause;
  }
  return false;
}

/**
 * Adaptador de `ChatModelPort` para qualquer API compatível com a OpenAI (Ollama, vLLM, OpenAI).
 * Um cliente por limite de tokens: o `ChatOpenAI` só respeita `maxTokens` do construtor.
 */
export class OpenAiChatModel implements ChatModelPort {
  private readonly clients: Record<'short' | 'long', ChatOpenAI>;

  constructor(private readonly cfg: { baseUrl: string; apiKey: string; model: string; timeoutMs: number }) {
    const make = (maxTokens: number) =>
      new ChatOpenAI({
        model: cfg.model,
        apiKey: cfg.apiKey,
        temperature: 0,
        maxTokens,
        timeout: cfg.timeoutMs,
        maxRetries: 0,
        configuration: { baseURL: cfg.baseUrl },
      });
    this.clients = { short: make(400), long: make(900) };
  }

  async structured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const client = this.clients[req.size ?? 'short'];
    const jsonSchema = z.toJSONSchema(req.schema, { target: 'draft-7' }) as Record<string, unknown>;
    const usage: LlmUsage = { model: this.cfg.model, input_tokens: 0, output_tokens: 0, attempts: 0 };
    let error: string | undefined;
    const messages = await CHAT_PROMPT.formatMessages({ system: req.system, user: req.user });
    for (let attempt = 0; attempt < 2; attempt++) {
      usage.attempts++;
      const msgs =
        attempt === 0
          ? messages
          : [...messages, new HumanMessage(`Your previous output was invalid (${error}). Reply again with valid JSON only.`)];
      let raw: string;
      try {
        const res = await client.invoke(msgs, {
          response_format: { type: 'json_schema', json_schema: { name: req.schemaName, schema: jsonSchema, strict: true } },
        } as never);
        usage.input_tokens += res.usage_metadata?.input_tokens ?? 0;
        usage.output_tokens += res.usage_metadata?.output_tokens ?? 0;
        raw = typeof res.content === 'string' ? res.content : JSON.stringify(res.content);
      } catch (err) {
        if (isProviderDown(err)) throw new ProviderUnavailableError('llm', { cause: err });
        if (isLengthLimit(err)) {
          error = 'output too long';
          continue;
        }
        throw err;
      }
      try {
        const parsed = req.schema.safeParse(JSON.parse(stripFences(raw)));
        if (parsed.success) return { value: parsed.data, usage };
        error = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 300);
      } catch {
        error = 'not valid JSON';
      }
    }
    return { value: null, usage, error };
  }

  async toolCalls(req: { system: string; user: string; tools: ToolSpec[] }): Promise<{ calls: ToolCall[]; usage: LlmUsage }> {
    // Tools no formato do LangChain. A execução não acontece aqui: o agente valida a citação e os argumentos e só então executa.
    const tools = req.tools.map((t) =>
      tool(async () => '', { name: t.name, description: t.description, schema: t.schema }),
    );
    try {
      const res = await this.clients.short.bindTools(tools).invoke(await CHAT_PROMPT.formatMessages({ system: req.system, user: req.user }));
      const usage: LlmUsage = {
        model: this.cfg.model,
        input_tokens: res.usage_metadata?.input_tokens ?? 0,
        output_tokens: res.usage_metadata?.output_tokens ?? 0,
        attempts: 1,
      };
      return { calls: (res.tool_calls ?? []).map((c) => ({ name: c.name, args: c.args ?? {} })), usage };
    } catch (err) {
      if (isProviderDown(err)) throw new ProviderUnavailableError('llm', { cause: err });
      // Chamada de tool cortada pelo limite: nenhuma tool válida, o agente segue o caminho seguro.
      if (isLengthLimit(err)) return { calls: [], usage: { model: this.cfg.model, input_tokens: 0, output_tokens: 0, attempts: 1 } };
      throw err;
    }
  }
}

/** Resposta cortada pelo limite de tokens: é saída inválida (refaz), não erro do sistema. */
export function isLengthLimit(err: unknown): boolean {
  const e = err as { name?: string; message?: string };
  return e?.name === 'LengthFinishReasonError' || /length limit was reached/i.test(e?.message ?? '');
}

function stripFences(s: string): string {
  return s.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
}
