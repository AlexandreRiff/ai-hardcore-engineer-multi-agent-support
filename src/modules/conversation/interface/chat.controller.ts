import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../shared/infrastructure/config.js';
import { TraceId, type TracedRequest } from '../../../shared/interface/trace-id.middleware.js';
import { ChatUseCase } from '../application/chat.use-case.js';
import { chatRequestSchema, type ChatRequest } from './chat.dto.js';

@Controller()
export class ChatController {
  constructor(
    @Inject(ChatUseCase) private readonly chat: ChatUseCase,
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
  ) {}

  /** Sempre 200 com o desfecho de negócio em `outcome`; erros de transporte saem em problem+json. */
  @Post('chat')
  @HttpCode(200)
  async handle(@Body({ schema: chatRequestSchema }) body: ChatRequest, @TraceId() traceId: string, @Req() req: TracedRequest) {
    const result = await this.chat.handle({ message: body.message, userId: body.user_id });
    req.chatMeta = { route: result.debug.route, plan: result.debug.plan, outcome: result.outcome, decided_by: result.debug.decided_by, masked: result.debug.masked };
    const { debug, ...publicPart } = result;
    return {
      ...publicPart,
      trace_id: traceId,
      ...(this.config.get('DEBUG_RESPONSE', { infer: true }) ? { debug } : {}),
    };
  }
}
