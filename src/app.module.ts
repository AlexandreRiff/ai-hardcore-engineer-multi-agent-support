import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ConversationModule } from './modules/conversation/conversation.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { SharedModule } from './shared/infrastructure/shared.module.js';
import { ProblemDetailsFilter } from './shared/interface/problem-details.filter.js';
import { RequestLogInterceptor } from './shared/interface/request-log.interceptor.js';
import { TraceIdMiddleware } from './shared/interface/trace-id.middleware.js';
import { validationPipe } from './shared/interface/validation.js';

@Module({
  imports: [SharedModule, ConversationModule, HealthModule],
  providers: [
    { provide: APP_PIPE, useValue: validationPipe },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestLogInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TraceIdMiddleware).forRoutes('*path');
  }
}
