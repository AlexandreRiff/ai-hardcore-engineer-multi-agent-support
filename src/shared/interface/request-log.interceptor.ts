import { Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { tap, type Observable } from 'rxjs';
import type { TracedRequest } from './trace-id.middleware.js';

/** Uma linha de log estruturado por requisição, sem a mensagem do lojista. O `trace_id` vem do logger da requisição. */
@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('http');

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<TracedRequest>();
    const started = Date.now();
    const write = (status: number) =>
      this.logger.log({
        event: 'request',
        method: req.method,
        path: req.path,
        status,
        duration_ms: Date.now() - started,
        ...(req.chatMeta ?? {}),
      });
    return next.handle().pipe(
      tap({
        next: () => write(ctx.switchToHttp().getResponse<{ statusCode: number }>().statusCode),
        error: (err: { status?: number; name?: string; getStatus?: () => number }) =>
          write(err?.name === 'ProviderUnavailableError' ? 503 : (err?.getStatus?.() ?? err?.status ?? 500)),
      }),
    );
  }
}
