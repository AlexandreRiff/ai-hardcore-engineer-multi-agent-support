import { Module } from '@nestjs/common';
import { EscalationModule } from '../escalation/index.js';
import { KnowledgeBaseModule } from '../knowledge-base/index.js';
import { MerchantModule } from '../merchant/index.js';
import { ChatUseCase } from './application/chat.use-case.js';
import { PersonalityAgent } from './application/personality.agent.js';
import { RouterAgent } from './application/router.agent.js';
import { ChatController } from './interface/chat.controller.js';

@Module({
  imports: [KnowledgeBaseModule, MerchantModule, EscalationModule],
  controllers: [ChatController],
  providers: [RouterAgent, PersonalityAgent, ChatUseCase],
})
export class ConversationModule {}
