import { OpenAIEmbeddings } from '@langchain/openai';
import { ProviderUnavailableError } from '../../../shared/domain/errors.js';
import { isProviderDown } from '../../../shared/infrastructure/openai-chat-model.js';
import type { EmbedderPort } from '../application/ports.js';

/** Embeddings pelo cliente oficial do LangChain, em qualquer provedor compatível com a API da OpenAI (ex.: Ollama). */
export class LangChainEmbedder implements EmbedderPort {
  private readonly client: OpenAIEmbeddings;

  constructor(baseUrl: string, model: string, apiKey = 'ollama') {
    this.client = new OpenAIEmbeddings({
      model,
      apiKey,
      batchSize: 32,
      maxRetries: 0,
      timeout: 120_000,
      configuration: { baseURL: baseUrl },
    });
  }

  async embed(texts: string[]): Promise<number[][]> {
    try {
      return await this.client.embedDocuments(texts);
    } catch (err) {
      if (isProviderDown(err)) throw new ProviderUnavailableError('embeddings', { cause: err });
      throw err;
    }
  }
}
