import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { KnowledgeBaseModule } from '../knowledge-base/index.js';
import { HealthController } from './health.controller.js';

@Module({ imports: [TerminusModule.forRoot({ errorLogStyle: 'json' }), KnowledgeBaseModule], controllers: [HealthController] })
export class HealthModule {}
